import { prisma } from '../../lib/prisma';
import { DAY_MS } from '../../constants/time.constants';
import { inr } from '../../utils/format.utils';
import { toNumber } from '../../utils/number.utils';
import type { Signal } from '../../lib/insight-records';
import { listApprovals } from '../approvals/approval.service';
import { daysToExpiry, expiringSoon } from '../masters/rate-card.service';
import { shipperIntelligence } from './intelligence.service';

/**
 * Shipper insight detectors: fixed rules over this shipper's own figures. Each rule decides whether an issue
 * exists, how severe it is and which figures support it, with minimum sample sizes so small numbers never
 * become alarming claims. The AI only rewrites the wording afterwards.
 */

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const hrs = (h: number) => (h >= 48 ? `${Math.round((h / 24) * 10) / 10} days` : `${h} hours`);

const MIN_DELIVERIES = 5;
const MIN_CARRIER_DELIVERIES = 3;
const MIN_OFFERS = 5;

/** The carrier's own reason, added to a trip fact so the wording step can use it. Empty when there is none. */
const reasonNote = (t: { carrierReason: { text: string } | null }) => (t.carrierReason ? ` · carrier says: ${t.carrierReason.text}` : '');

export async function detectShipperInsights(shipperId: string): Promise<Signal[]> {
  const now = Date.now();
  const [d, approvals, claims, exceptions, cards] = await Promise.all([
    shipperIntelligence(shipperId, 'month', 'week'),
    listApprovals(shipperId),
    prisma.claim.findMany({
      where: { trip: { shipperId }, status: { in: ['RAISED', 'AWAITING_HEAD'] } },
      select: { amount: true, kind: true, createdAt: true },
    }),
    prisma.tripException.findMany({
      where: { trip: { shipperId }, status: 'OPEN' },
      select: { kind: true, createdAt: true, trip: { select: { number: true } } },
    }),
    prisma.rateCard.findMany({
      where: { shipperId, validTo: { not: null } },
      include: { carrier: { select: { name: true } } },
    }),
  ]);
  const o = d.operational;
  const f = d.financial;
  const period = d.period.label;
  const out: Signal[] = [];

  // Shipment health -------------------------------------------------------------------------
  const late = o.attentionTrips.filter((t) => t.health === 'delayed');
  if (o.delayed > 0) {
    const worst = Math.max(0, ...late.map((t) => t.hoursLate ?? 0));
    out.push({
      code: 'DELAYED_SHIPMENTS',
      category: 'shipment-health',
      severity: o.delayed >= 3 || worst >= 24 ? 'CRITICAL' : 'HIGH',
      metric: { label: 'shipments past their promised ETA', value: String(o.delayed) },
      facts: [
        { label: 'Shipments in transit', value: String(o.active) },
        ...late
          .slice(0, 5)
          .map((t) => ({
            label: `${t.shipment} · ${t.lane}`,
            value: `${hrs(t.hoursLate ?? 0)} late${t.carrier ? ` · ${t.carrier}` : ''}${reasonNote(t)}`,
          })),
      ],
      sampleSize: null,
      period: 'Now',
      target: 'shipments',
      draft: {
        title: `${plural(o.delayed, 'shipment is', 'shipments are')} past the promised delivery time`,
        whatHappened: `${plural(o.delayed, 'shipment')} in transit ${o.delayed === 1 ? 'has' : 'have'} passed the ETA promised at loading. The longest is ${hrs(worst)} late.`,
        whyItMatters: 'Late deliveries hold up the receiving plant and can cost detention and customer goodwill.',
        rootCause: null,
        recommendation: 'Open each late shipment, call the carrier for a new ETA and tell the receiver.',
      },
    });
  }
  const risky = o.attentionTrips.filter((t) => t.health === 'at-risk');
  if (o.atRisk > 0) {
    const silent = risky.filter((t) => t.reasons.some((r) => r.startsWith('no location update'))).length;
    out.push({
      code: 'AT_RISK_SHIPMENTS',
      category: 'shipment-health',
      severity: o.atRisk >= 3 ? 'HIGH' : 'MEDIUM',
      metric: { label: 'shipments at risk of late delivery', value: String(o.atRisk) },
      facts: risky.slice(0, 5).map((t) => ({ label: `${t.shipment} · ${t.lane}`, value: `${t.reasons.join(', ')}${reasonNote(t)}` })),
      sampleSize: null,
      period: 'Now',
      target: 'shipments',
      draft: {
        title: `${plural(o.atRisk, 'shipment is', 'shipments are')} at risk of arriving late`,
        whatHappened: `${plural(o.atRisk, 'shipment')} in transit ${o.atRisk === 1 ? 'is' : 'are'} within 6 hours of the promised ETA, ${o.atRisk === 1 ? 'reports' : 'report'} an arrival after it, or ${o.atRisk === 1 ? 'has' : 'have'} had no location update for 12 hours or more.`,
        whyItMatters: 'Acting before the ETA passes gives time to warn the receiver or arrange a fix.',
        rootCause:
          silent > 0 && risky.length > 0
            ? `${silent} of the ${risky.length} shown ${silent === 1 ? 'has' : 'have'} had no location update for 12 hours or more.`
            : null,
        recommendation: 'Ask the carriers of these shipments for a location update and a confirmed ETA.',
      },
    });
  }
  const del = o.deliveryOnTimePct;
  if (
    o.delivered >= MIN_DELIVERIES &&
    del.current != null &&
    del.previous != null &&
    Math.abs(del.current - del.previous) >= 10
  ) {
    const down = del.current < del.previous;
    out.push({
      code: down ? 'ON_TIME_DROP' : 'ON_TIME_UP',
      category: 'shipment-health',
      severity: down ? 'HIGH' : 'LOW',
      positive: !down,
      metric: { label: 'delivered on time', value: `${del.current}%` },
      comparison: {
        label: 'On-time delivery',
        current: del.current,
        previous: del.previous,
        unit: 'pct',
        better: 'up',
      },
      facts: [
        { label: 'On time this period', value: `${del.current}%` },
        { label: 'On time previous period', value: `${del.previous}%` },
        { label: 'Deliveries', value: String(o.delivered) },
      ],
      sampleSize: plural(o.delivered, 'delivery', 'deliveries'),
      period,
      target: 'scorecard',
      draft: down
        ? {
            title: `On-time delivery fell from ${del.previous}% to ${del.current}%`,
            whatHappened: `${del.current}% of ${o.delivered} deliveries this period arrived by the promised ETA, down from ${del.previous}% in the previous period.`,
            whyItMatters: 'Falling on-time delivery means more waiting at receiving plants and less reliable planning.',
            rootCause: null,
            recommendation:
              'Check the carrier on-time table below to see which carriers slipped, and raise it with them.',
          }
        : {
            title: `On-time delivery improved from ${del.previous}% to ${del.current}%`,
            whatHappened: `${del.current}% of ${o.delivered} deliveries arrived on time, up from ${del.previous}%.`,
            whyItMatters: 'Reliable deliveries reduce waiting and detention at receiving plants.',
            rootCause: null,
            recommendation: 'Keep allocating volume to the carriers driving this improvement.',
          },
    });
  }
  const pick = o.pickupOnTimePct;
  if (o.pickupsMeasured >= MIN_DELIVERIES && pick.current != null && pick.current < 80) {
    out.push({
      code: 'PICKUP_LATE',
      category: 'shipment-health',
      severity: pick.current < 60 ? 'HIGH' : 'MEDIUM',
      metric: { label: 'trucks at the plant by reporting time', value: `${pick.current}%` },
      ...(pick.previous != null
        ? {
            comparison: {
              label: 'Trucks on time at pickup',
              current: pick.current,
              previous: pick.previous,
              unit: 'pct' as const,
              better: 'up' as const,
            },
          }
        : {}),
      facts: [
        { label: 'On time at pickup', value: `${pick.current}%` },
        { label: 'Pickups measured', value: String(o.pickupsMeasured) },
      ],
      sampleSize: plural(o.pickupsMeasured, 'pickup'),
      period,
      target: 'scorecard',
      draft: {
        title: `Only ${pick.current}% of trucks reached the plant by reporting time`,
        whatHappened: `Of ${o.pickupsMeasured} pickups where the driver marked arrival, ${pick.current}% arrived by the reporting time you set.`,
        whyItMatters: 'Late trucks idle your loading bay and push back dispatch for every shipment after them.',
        rootCause: null,
        recommendation: 'Share the reporting time with carriers at award and follow up on repeat late arrivals.',
      },
    });
  }

  // Carrier performance -------------------------------------------------------------------
  for (const c of o.carrierChanges) {
    if (c.delivered < MIN_CARRIER_DELIVERIES || c.onTimePct == null || c.previousOnTimePct == null) continue;
    if (c.previousOnTimePct - c.onTimePct < 15) continue;
    out.push({
      code: 'CARRIER_ON_TIME_DROP',
      entityKey: c.carrier,
      category: 'carrier-performance',
      severity: 'MEDIUM',
      metric: { label: `${c.carrier} on time`, value: `${c.onTimePct}%` },
      comparison: {
        label: `${c.carrier} on-time`,
        current: c.onTimePct,
        previous: c.previousOnTimePct,
        unit: 'pct',
        better: 'up',
      },
      facts: [
        { label: 'Carrier', value: c.carrier },
        { label: 'Deliveries this period', value: String(c.delivered) },
        { label: 'On time now', value: `${c.onTimePct}%` },
        { label: 'On time before', value: `${c.previousOnTimePct}%` },
      ],
      sampleSize: plural(c.delivered, 'delivery', 'deliveries'),
      period,
      target: 'scorecard',
      draft: {
        title: `${c.carrier}'s on-time delivery dropped to ${c.onTimePct}%`,
        whatHappened: `${c.carrier} delivered ${c.onTimePct}% of ${c.delivered} shipments on time this period, against ${c.previousOnTimePct}% before.`,
        whyItMatters: 'A carrier slipping on reliability affects every lane they serve for you.',
        rootCause: null,
        recommendation: `Review ${c.carrier}'s late shipments and discuss them before awarding more loads.`,
      },
    });
  }
  for (const a of o.carrierAcceptance) {
    const answered = a.accepted + a.declined + a.expired;
    if (answered < MIN_OFFERS || a.acceptancePct == null || a.acceptancePct >= 60) continue;
    out.push({
      code: 'CARRIER_LOW_ACCEPTANCE',
      entityKey: a.carrier,
      category: 'carrier-performance',
      severity: 'MEDIUM',
      metric: { label: `of offers taken by ${a.carrier}`, value: `${a.acceptancePct}%` },
      facts: [
        { label: 'Offers answered', value: String(answered) },
        { label: 'Accepted or quoted', value: String(a.accepted) },
        { label: 'Declined', value: String(a.declined) },
        { label: 'Let expire', value: String(a.expired) },
      ],
      sampleSize: plural(answered, 'offer'),
      period,
      target: 'scorecard',
      draft: {
        title: `${a.carrier} took only ${a.acceptancePct}% of your offers`,
        whatHappened: `Of ${answered} offers to ${a.carrier} this period, ${a.accepted} were accepted or quoted, ${a.declined} declined and ${a.expired} expired.`,
        whyItMatters:
          'Offers that are declined or left to expire slow down truck placement and can push loads to spot rates.',
        rootCause:
          a.expired > a.declined
            ? `Most unaccepted offers (${a.expired}) expired without an answer rather than being declined.`
            : `Most unaccepted offers (${a.declined}) were declined.`,
        recommendation: `Check ${a.carrier}'s capacity on these lanes, or move them lower in the offer order.`,
      },
    });
  }

  // Lanes ------------------------------------------------------------------------------------
  for (const l of o.lanes) {
    if (l.delivered < MIN_CARRIER_DELIVERIES || l.onTimePct == null || l.onTimePct >= 70) continue;
    out.push({
      code: 'LANE_ON_TIME_LOW',
      entityKey: l.lane,
      category: 'lanes',
      severity: 'MEDIUM',
      metric: { label: `on time on ${l.lane}`, value: `${l.onTimePct}%` },
      facts: [
        { label: 'Lane', value: l.lane },
        { label: 'Deliveries', value: String(l.delivered) },
        { label: 'On time', value: `${l.onTimePct}%` },
        ...(l.avgTransitHours != null ? [{ label: 'Average transit', value: hrs(l.avgTransitHours) }] : []),
      ],
      sampleSize: plural(l.delivered, 'delivery', 'deliveries'),
      period,
      target: 'reports',
      draft: {
        title: `${l.lane} delivers on time only ${l.onTimePct}% of the time`,
        whatHappened: `${l.onTimePct}% of ${l.delivered} deliveries on ${l.lane} arrived by the promised ETA this period.`,
        whyItMatters: 'A lane that is regularly late needs a realistic promised ETA or a different carrier mix.',
        rootCause: null,
        recommendation: `Compare carriers on ${l.lane} and check whether the promised transit time is realistic.`,
      },
    });
  }

  // Money --------------------------------------------------------------------------------------
  if (f.budget != null && f.budgetedSpend != null && f.budgetedSpend > f.budget * 1.05) {
    const overPct = Math.round(((f.budgetedSpend - f.budget) / f.budget) * 100);
    const worst = f.lanes
      .filter((l) => l.budget != null && l.spend! > l.budget)
      .sort((a, b) => b.spend! - b.budget! - (a.spend! - a.budget!));
    out.push({
      code: 'OVER_BUDGET',
      category: 'financial',
      severity: overPct >= 20 ? 'CRITICAL' : 'HIGH',
      metric: { label: 'over budget', value: `${overPct}%` },
      facts: [
        { label: 'Spend on budgeted shipments', value: inr(f.budgetedSpend) },
        { label: 'Budget', value: inr(f.budget) },
        { label: 'Over by', value: inr(f.budgetedSpend - f.budget) },
        ...worst.slice(0, 3).map((l) => ({ label: l.lane, value: `${inr(l.spend!)} vs ${inr(l.budget!)} budget` })),
      ],
      sampleSize: null,
      period,
      target: 'reports',
      draft: {
        title: `Freight spend is ${overPct}% over budget`,
        whatHappened: `Shipments with a budget cost ${inr(f.budgetedSpend)} against a budget of ${inr(f.budget)} this period.`,
        whyItMatters: 'Overspend on freight goes straight to landed cost and margins.',
        rootCause: worst[0]
          ? `${worst[0].lane} has the largest overspend: ${inr(worst[0].spend!)} against ${inr(worst[0].budget!)}.`
          : null,
        recommendation: 'Review the over-budget lanes and check whether rate cards or budgets need updating.',
      },
    });
  }
  if (f.discrepancies.count > 0) {
    out.push({
      code: 'RATE_DISCREPANCY',
      category: 'financial',
      severity: Math.abs(f.discrepancies.total ?? 0) >= 50_000 ? 'HIGH' : 'MEDIUM',
      metric: { label: 'invoices that differ from the agreed amount', value: String(f.discrepancies.count) },
      facts: [
        { label: 'Net difference', value: inr(f.discrepancies.total ?? 0) },
        ...f.discrepancies.rows
          .slice(0, 4)
          .map((r) => ({
            label: `${r.shipment}${r.carrier ? ` · ${r.carrier}` : ''}`,
            value: `agreed ${inr(r.agreed ?? 0)}, invoiced ${inr(r.invoiced ?? 0)}`,
          })),
      ],
      sampleSize: null,
      period,
      target: 'approvals',
      draft: {
        title: `${plural(f.discrepancies.count, 'invoice')} ${f.discrepancies.count === 1 ? 'differs' : 'differ'} from the agreed freight`,
        whatHappened: `Invoiced freight does not match the awarded amount on ${plural(f.discrepancies.count, 'shipment')}, a net difference of ${inr(f.discrepancies.total ?? 0)}.`,
        whyItMatters: 'Paying above the agreed rate leaks money; each difference should be explained before payment.',
        rootCause: null,
        recommendation: 'Query these invoices with the carriers before approving payment.',
      },
    });
  }
  const awarded = f.contract.shipments + f.spot.shipments;
  const spotSpend = f.spot.spend ?? 0;
  const totalSpend = spotSpend + (f.contract.spend ?? 0);
  if (awarded >= MIN_DELIVERIES && totalSpend > 0) {
    const share = Math.round((spotSpend / totalSpend) * 100);
    if (share >= 40)
      out.push({
        code: 'HIGH_SPOT_SHARE',
        category: 'financial',
        severity: 'MEDIUM',
        metric: { label: 'of spend at spot (quoted) rates', value: `${share}%` },
        facts: [
          { label: 'Spot spend', value: inr(spotSpend) },
          { label: 'Spot shipments', value: String(f.spot.shipments) },
          { label: 'Contract spend', value: inr(f.contract.spend ?? 0) },
          { label: 'Contract shipments', value: String(f.contract.shipments) },
        ],
        sampleSize: plural(awarded, 'awarded shipment'),
        period,
        target: 'rate-cards',
        draft: {
          title: `${share}% of freight spend went at spot rates`,
          whatHappened: `${f.spot.shipments} of ${awarded} awarded shipments were not at a rate card rate, worth ${inr(spotSpend)}.`,
          whyItMatters: 'Spot rates are less predictable than contract rates and harder to budget.',
          rootCause: null,
          recommendation: 'Add rate cards for lanes you book often so they are awarded at contract rates.',
        },
      });
  }

  // Approvals and exceptions ------------------------------------------------------------------
  const ageDays = (d0: Date) => (now - d0.getTime()) / DAY_MS;
  const stale = approvals.filter((a) => ageDays(a.createdAt) >= 2);
  if (stale.length) {
    const oldest = Math.round(Math.max(...stale.map((a) => ageDays(a.createdAt))) * 10) / 10;
    const kinds = new Map<string, number>();
    for (const a of stale) kinds.set(a.kindLabel, (kinds.get(a.kindLabel) ?? 0) + 1);
    out.push({
      code: 'APPROVALS_WAITING',
      category: 'approvals',
      severity: oldest >= 5 ? 'HIGH' : 'MEDIUM',
      metric: { label: 'approvals waiting 2 days or more', value: String(stale.length) },
      facts: [
        { label: 'Oldest waiting', value: `${oldest} days` },
        { label: 'Value waiting', value: inr(stale.reduce((s, a) => s + a.amount, 0)) },
        ...[...kinds.entries()].map(([k, n]) => ({ label: k, value: String(n) })),
      ],
      sampleSize: null,
      period: 'Now',
      target: 'approvals',
      draft: {
        title: `${plural(stale.length, 'approval has', 'approvals have')} waited 2 days or more`,
        whatHappened: `${plural(stale.length, 'decision')} ${stale.length === 1 ? 'is' : 'are'} pending, the oldest for ${oldest} days.`,
        whyItMatters: 'Late approvals hold up awards and carrier payments, which strains carrier relationships.',
        rootCause: null,
        recommendation: 'Open Approvals and clear the oldest items first.',
      },
    });
  }
  if (claims.length) {
    const value = claims.reduce((s, c) => s + toNumber(c.amount)!, 0);
    out.push({
      code: 'CLAIMS_OPEN',
      category: 'approvals',
      severity: 'MEDIUM',
      metric: { label: 'claims not settled', value: String(claims.length) },
      facts: [
        { label: 'Claim value', value: inr(value) },
        { label: 'Damage claims', value: String(claims.filter((c) => c.kind === 'DAMAGE').length) },
        { label: 'Shortage claims', value: String(claims.filter((c) => c.kind === 'SHORTAGE').length) },
      ],
      sampleSize: null,
      period: 'Now',
      target: 'approvals',
      draft: {
        title: `${plural(claims.length, 'claim')} worth ${inr(value)} ${claims.length === 1 ? 'is' : 'are'} still open`,
        whatHappened: `${plural(claims.length, 'damage or shortage claim')} ${claims.length === 1 ? 'is' : 'are'} raised but not yet settled.`,
        whyItMatters: 'Open claims delay invoice settlement and recovery of the loss.',
        rootCause: null,
        recommendation: 'Review open claims and approve or follow up with the carriers.',
      },
    });
  }
  if (exceptions.length) {
    out.push({
      code: 'EXCEPTIONS_OPEN',
      category: 'approvals',
      severity: 'HIGH',
      metric: { label: 'on-road exceptions waiting for a decision', value: String(exceptions.length) },
      facts: exceptions.slice(0, 5).map((e) => ({ label: e.trip.number, value: e.kind.toLowerCase() })),
      sampleSize: null,
      period: 'Now',
      target: 'approvals',
      draft: {
        title: `${plural(exceptions.length, 'on-road exception needs', 'on-road exceptions need')} a decision`,
        whatHappened: `Carriers reported ${plural(exceptions.length, 'breakdown, accident or delay', 'breakdowns, accidents or delays')} that ${exceptions.length === 1 ? 'is' : 'are'} still open.`,
        whyItMatters: 'Each open exception is a shipment that may miss its delivery without your decision.',
        rootCause: null,
        recommendation: "Open the affected shipments and accept or reject the carrier's proposed fix.",
      },
    });
  }

  // POD and compliance --------------------------------------------------------------------------
  if (o.podsPending.count > 0 && (o.podsPending.oldestDays ?? 0) >= 3) {
    out.push({
      code: 'PODS_PENDING',
      category: 'pod-compliance',
      severity: (o.podsPending.oldestDays ?? 0) >= 7 ? 'HIGH' : 'MEDIUM',
      metric: { label: 'delivered shipments without an accepted POD', value: String(o.podsPending.count) },
      facts: [
        { label: 'Waiting for POD', value: String(o.podsPending.count) },
        { label: 'Oldest delivered', value: `${o.podsPending.oldestDays} days ago` },
      ],
      sampleSize: null,
      period: 'Now',
      target: 'pods',
      draft: {
        title: `${plural(o.podsPending.count, 'delivered shipment is', 'delivered shipments are')} waiting for POD`,
        whatHappened: `The oldest was delivered ${o.podsPending.oldestDays} days ago and still has no accepted POD.`,
        whyItMatters: 'Without an accepted POD the shipment cannot be invoiced or closed, and claims get harder.',
        rootCause: null,
        recommendation: 'Review uploaded PODs, and ask carriers to upload the missing ones.',
      },
    });
  }
  const expiring = cards
    .filter(expiringSoon)
    .map((c) => ({ carrier: c.carrier.name, days: daysToExpiry(c)! }))
    .sort((a, b) => a.days - b.days);
  if (expiring.length) {
    out.push({
      code: 'RATE_CARDS_EXPIRING',
      category: 'pod-compliance',
      severity: expiring[0]!.days <= 15 ? 'HIGH' : 'LOW',
      metric: { label: 'rate cards ending within 30 days', value: String(expiring.length) },
      facts: expiring.slice(0, 5).map((e) => ({ label: e.carrier, value: `ends in ${plural(e.days, 'day')}` })),
      sampleSize: null,
      period: 'Next 30 days',
      target: 'rate-cards',
      draft: {
        title: `${plural(expiring.length, 'rate card ends', 'rate cards end')} soon`,
        whatHappened: `The first ends in ${plural(expiring[0]!.days, 'day')} (${expiring[0]!.carrier}).`,
        whyItMatters: 'When a rate card lapses, shipments on its lanes fall back to spot quotes.',
        rootCause: null,
        recommendation: 'Renew or renegotiate these rate cards before they end.',
      },
    });
  }
  return out;
}

export const SHIPPER_WORDING_PROMPT = `You polish insight text for a shipper's logistics dashboard in India. The user message is a JSON list. Each item has a code, "figures" computed by our system, and a "draft" with title, whatHappened, whyItMatters, recommendation and rootCause.

Rewrite each draft so it reads clearly to a logistics manager. Return every item with the same code.
Rules:
- Use ONLY numbers that appear in that item's figures or draft. Never calculate, estimate, round differently or add numbers.
- title: one sentence, at most 90 characters, stating the issue or good news.
- whatHappened: at most 2 sentences of facts. whyItMatters: 1 sentence on operational or cost impact. recommendation: 1 specific action the user can take in the app.
- rootCause: if the draft rootCause is empty, return an empty string. Otherwise restate it; never invent a cause.
- Write rupees in Indian style with commas, for example ₹4,12,000. No lakh or crore words.
- Never suggest awarding, approving or paying anything automatically.`;
