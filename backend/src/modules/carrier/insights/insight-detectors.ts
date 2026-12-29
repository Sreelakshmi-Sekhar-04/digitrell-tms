import { inr } from '../../../utils/format.utils';
import type { Signal } from '../../../lib/insight-records';
import { hrs, plural } from '../../insights/insight-detectors';
import { carrierIntelligence } from './intelligence.service';

/**
 * Carrier insight detectors: fixed rules over THIS carrier's own trips, fleet, invoices and drivers.
 * Nothing about other carriers, who else quoted, or shippers' budgets is read or shown.
 */

const MIN_DELIVERIES = 5;

export async function detectCarrierInsights(carrierId: string): Promise<Signal[]> {
  const d = await carrierIntelligence(carrierId, 'month', 'week');
  const o = d.operational;
  const fl = o.fleet;
  const f = d.financial;
  const period = d.period.label;
  const out: Signal[] = [];

  // Trips -----------------------------------------------------------------------------------
  const late = o.attentionTrips.filter((t) => t.health === 'delayed');
  if (o.delayed > 0) {
    const worst = Math.max(0, ...late.map((t) => t.hoursLate ?? 0));
    out.push({
      code: 'DELAYED_TRIPS',
      category: 'trips',
      severity: o.delayed >= 3 || worst >= 24 ? 'CRITICAL' : 'HIGH',
      metric: { label: 'trips past the promised ETA', value: String(o.delayed) },
      facts: late
        .slice(0, 5)
        .map((t) => ({ label: `${t.shipment} · ${t.lane}`, value: `${hrs(t.hoursLate ?? 0)} late` })),
      sampleSize: null,
      period: 'Now',
      target: 'shipments',
      draft: {
        title: `${plural(o.delayed, 'trip is', 'trips are')} past the promised delivery time`,
        whatHappened: `${plural(o.delayed, 'running trip')} ${o.delayed === 1 ? 'has' : 'have'} passed the ETA promised to the shipper. The longest is ${hrs(worst)} late.`,
        whyItMatters: 'Late deliveries hurt your on-time score with shippers and can lead to detention disputes.',
        rootCause: null,
        recommendation: 'Call the drivers, post a location update and tell the shipper the new ETA.',
      },
    });
  }
  const risky = o.attentionTrips.filter((t) => t.health === 'at-risk');
  if (o.atRisk > 0) {
    const silent = risky.filter((t) => t.reasons.some((r) => r.startsWith('no location update'))).length;
    out.push({
      code: 'AT_RISK_TRIPS',
      category: 'trips',
      severity: o.atRisk >= 3 ? 'HIGH' : 'MEDIUM',
      metric: { label: 'trips at risk of arriving late', value: String(o.atRisk) },
      facts: risky.slice(0, 5).map((t) => ({ label: `${t.shipment} · ${t.lane}`, value: t.reasons.join(', ') })),
      sampleSize: null,
      period: 'Now',
      target: 'shipments',
      draft: {
        title: `${plural(o.atRisk, 'trip is', 'trips are')} at risk of arriving late`,
        whatHappened: `${plural(o.atRisk, 'trip')} ${o.atRisk === 1 ? 'is' : 'are'} within 6 hours of the promised ETA, ${o.atRisk === 1 ? 'reports' : 'report'} an arrival after it, or ${o.atRisk === 1 ? 'has' : 'have'} had no location update for 12 hours or more.`,
        whyItMatters: 'Shippers see these as at risk too; an update now protects your on-time record.',
        rootCause:
          silent > 0 && risky.length > 0
            ? `${silent} of the ${risky.length} shown ${silent === 1 ? 'has' : 'have'} had no location update for 12 hours or more.`
            : null,
        recommendation: 'Post a location update for each of these trips.',
      },
    });
  }
  if (o.podsPending.count > 0 && (o.podsPending.oldestDays ?? 0) >= 2) {
    out.push({
      code: 'PODS_PENDING',
      category: 'trips',
      severity: (o.podsPending.oldestDays ?? 0) >= 7 ? 'HIGH' : 'MEDIUM',
      metric: { label: 'delivered trips without an accepted POD', value: String(o.podsPending.count) },
      facts: [
        { label: 'Waiting for POD', value: String(o.podsPending.count) },
        { label: 'Oldest delivered', value: `${o.podsPending.oldestDays} days ago` },
      ],
      sampleSize: null,
      period: 'Now',
      target: 'pods',
      draft: {
        title: `${plural(o.podsPending.count, 'delivered trip is', 'delivered trips are')} waiting for POD`,
        whatHappened: `The oldest was delivered ${o.podsPending.oldestDays} days ago and its POD is not accepted yet.`,
        whyItMatters: 'No accepted POD means no invoice and no payment for that trip.',
        rootCause: null,
        recommendation: 'Upload the signed LR photos for these trips.',
      },
    });
  }

  // Compliance --------------------------------------------------------------------------------
  const expired = o.documents.truckAlerts.filter((a) => a.daysLeft < 0);
  if (fl.blockedByDocuments > 0) {
    out.push({
      code: 'TRUCKS_BLOCKED',
      category: 'compliance',
      severity: 'CRITICAL',
      metric: { label: 'trucks with an expired document', value: String(fl.blockedByDocuments) },
      facts: expired
        .slice(0, 5)
        .map((a) => ({ label: `${a.truck} · ${a.document}`, value: `expired ${plural(-a.daysLeft, 'day')} ago` })),
      sampleSize: null,
      period: 'Now',
      target: 'documents',
      draft: {
        title: `${plural(fl.blockedByDocuments, 'truck has', 'trucks have')} an expired document`,
        whatHappened: `${plural(fl.blockedByDocuments, 'truck')} cannot legally run until the expired document is renewed.`,
        whyItMatters: 'A blocked truck earns nothing and cannot be assigned to new trips.',
        rootCause: null,
        recommendation: 'Renew the expired documents and update the dates in Fleet.',
      },
    });
  }
  const soon = o.documents.truckAlerts.filter((a) => a.daysLeft >= 0);
  if (soon.length) {
    out.push({
      code: 'DOCS_EXPIRING',
      category: 'compliance',
      severity: soon.some((a) => a.daysLeft <= 7) ? 'HIGH' : 'MEDIUM',
      metric: { label: `truck documents due within ${o.documents.withinDays} days`, value: String(soon.length) },
      facts: soon
        .slice(0, 6)
        .map((a) => ({
          label: `${a.truck} · ${a.document}`,
          value: a.daysLeft === 0 ? 'expires today' : `${plural(a.daysLeft, 'day')} left`,
        })),
      sampleSize: null,
      period: `Next ${o.documents.withinDays} days`,
      target: 'documents',
      draft: {
        title: `${plural(soon.length, 'truck document expires', 'truck documents expire')} soon`,
        whatHappened: `The first is due in ${plural(soon[0]!.daysLeft, 'day')} (${soon[0]!.truck}, ${soon[0]!.document}).`,
        whyItMatters: 'An expired document blocks the truck from new trips.',
        rootCause: null,
        recommendation: 'Plan renewals now and update the new expiry dates in Fleet.',
      },
    });
  }
  if (o.documents.licencesExpiring > 0) {
    out.push({
      code: 'LICENCES_EXPIRING',
      category: 'drivers',
      severity: 'MEDIUM',
      metric: { label: 'driver licences due within 30 days', value: String(o.documents.licencesExpiring) },
      facts: [{ label: 'Licences due within 30 days', value: String(o.documents.licencesExpiring) }],
      sampleSize: null,
      period: 'Next 30 days',
      target: 'fleet',
      draft: {
        title: `${plural(o.documents.licencesExpiring, 'driver licence expires', 'driver licences expire')} within 30 days`,
        whatHappened: `${plural(o.documents.licencesExpiring, 'driver')} need${o.documents.licencesExpiring === 1 ? 's' : ''} a licence renewal soon.`,
        whyItMatters: 'A driver with an expired licence cannot be assigned to trips.',
        rootCause: null,
        recommendation: 'Remind these drivers to renew and update their licence dates.',
      },
    });
  }

  // Fleet ------------------------------------------------------------------------------------
  if (fl.idleCount > 0) {
    out.push({
      code: 'IDLE_TRUCKS',
      category: 'fleet',
      severity: fl.trucks && fl.idleCount / fl.trucks >= 0.3 ? 'HIGH' : 'MEDIUM',
      metric: { label: `trucks idle ${fl.idleOverDays} days or more`, value: String(fl.idleCount) },
      facts: [
        { label: 'Active trucks', value: String(fl.trucks) },
        ...fl.idle
          .slice(0, 5)
          .map((t) => ({
            label: `${t.truck} · ${t.truckType}`,
            value: t.idleDays == null ? 'no trips yet' : `${t.idleDays} days idle`,
          })),
      ],
      sampleSize: plural(fl.trucks, 'truck'),
      period: 'Now',
      target: 'fleet',
      draft: {
        title: `${plural(fl.idleCount, 'truck has', 'trucks have')} been idle for ${fl.idleOverDays} days or more`,
        whatHappened: `${fl.idleCount} of ${fl.trucks} active trucks have not been on a trip for at least ${fl.idleOverDays} days.`,
        whyItMatters: 'Idle trucks still cost EMI, insurance and driver wages without earning.',
        rootCause: null,
        recommendation: 'Quote on open requests that match these truck types.',
      },
    });
  }
  const u = fl.utilisationPct;
  if (u.current != null && u.previous != null && Math.abs(u.current - u.previous) >= 10 && fl.trucks > 0) {
    const down = u.current < u.previous;
    out.push({
      code: down ? 'UTILISATION_DROP' : 'UTILISATION_UP',
      category: 'fleet',
      severity: down ? 'MEDIUM' : 'LOW',
      positive: !down,
      metric: { label: 'fleet utilisation', value: `${u.current}%` },
      comparison: { label: 'Fleet utilisation', current: u.current, previous: u.previous, unit: 'pct', better: 'up' },
      facts: [
        { label: 'Utilisation now', value: `${u.current}%` },
        { label: 'Utilisation before', value: `${u.previous}%` },
        { label: 'Active trucks', value: String(fl.trucks) },
      ],
      sampleSize: plural(fl.trucks, 'truck'),
      period,
      target: 'fleet',
      draft: {
        title: down
          ? `Fleet utilisation fell from ${u.previous}% to ${u.current}%`
          : `Fleet utilisation rose from ${u.previous}% to ${u.current}%`,
        whatHappened: `Your trucks spent ${u.current}% of their days on a trip this period, against ${u.previous}% before.`,
        whyItMatters: down
          ? 'Lower utilisation spreads fixed truck costs over fewer earning days.'
          : 'Higher utilisation spreads fixed truck costs over more earning days.',
        rootCause: null,
        recommendation: down
          ? 'Look at idle trucks and quote on matching open requests.'
          : 'Keep quoting on the lanes that are filling your trucks.',
      },
    });
  }

  // Money ------------------------------------------------------------------------------------
  if (f.invoices.overdueCount > 0) {
    out.push({
      code: 'OVERDUE_INVOICES',
      category: 'financial',
      severity: 'HIGH',
      metric: { label: 'overdue', value: inr(f.invoices.overdue ?? 0) },
      facts: [
        { label: 'Overdue invoices', value: String(f.invoices.overdueCount) },
        { label: 'Overdue amount', value: inr(f.invoices.overdue ?? 0) },
        { label: 'All outstanding', value: inr(f.invoices.outstanding ?? 0) },
      ],
      sampleSize: null,
      period: 'Now',
      target: 'invoices',
      draft: {
        title: `${inr(f.invoices.overdue ?? 0)} in invoices is past the due date`,
        whatHappened: `${plural(f.invoices.overdueCount, 'invoice')} worth ${inr(f.invoices.overdue ?? 0)} ${f.invoices.overdueCount === 1 ? 'is' : 'are'} unpaid after the due date.`,
        whyItMatters: 'Overdue payments tie up cash you need for diesel, tolls and driver advances.',
        rootCause: null,
        recommendation: 'Follow up with the shippers on the overdue invoices.',
      },
    });
  }

  // Drivers -----------------------------------------------------------------------------------
  if (o.settlements.open > 0) {
    out.push({
      code: 'SETTLEMENTS_OPEN',
      category: 'drivers',
      severity: 'MEDIUM',
      metric: { label: 'driver settlements still open', value: String(o.settlements.open) },
      facts: [
        { label: 'Open settlements', value: String(o.settlements.open) },
        { label: 'Open balance', value: inr(o.settlements.balance ?? 0) },
      ],
      sampleSize: null,
      period: 'Now',
      target: 'shipments',
      draft: {
        title: `${plural(o.settlements.open, 'driver settlement is', 'driver settlements are')} still open after delivery`,
        whatHappened: `Trips were delivered but ${plural(o.settlements.open, 'settlement')} with drivers ${o.settlements.open === 1 ? 'is' : 'are'} not closed.`,
        whyItMatters: 'Open settlements hide your real trip cost and can cause disputes with drivers.',
        rootCause: null,
        recommendation: 'Record the driver expenses and close the settlements.',
      },
    });
  }
  if (o.settlements.advancesWaiting > 0) {
    out.push({
      code: 'ADVANCES_WAITING',
      category: 'drivers',
      severity: 'MEDIUM',
      metric: { label: 'driver advances waiting for approval', value: String(o.settlements.advancesWaiting) },
      facts: [{ label: 'Advances waiting', value: String(o.settlements.advancesWaiting) }],
      sampleSize: null,
      period: 'Now',
      target: 'shipments',
      draft: {
        title: `${plural(o.settlements.advancesWaiting, 'driver advance is', 'driver advances are')} waiting for approval`,
        whatHappened: `${plural(o.settlements.advancesWaiting, 'advance')} ${o.settlements.advancesWaiting === 1 ? 'needs' : 'need'} an approver before the driver is paid.`,
        whyItMatters: 'Drivers waiting for diesel or toll money may stop on the road.',
        rootCause: null,
        recommendation: 'Approve or reject the waiting advances in Approvals.',
      },
    });
  }

  // Performance -----------------------------------------------------------------------------
  if (o.missedOffers >= 2) {
    out.push({
      code: 'MISSED_OFFERS',
      category: 'performance',
      severity: 'MEDIUM',
      metric: { label: 'offers that expired without an answer', value: String(o.missedOffers) },
      facts: [{ label: 'Expired offers this period', value: String(o.missedOffers) }],
      sampleSize: null,
      period,
      target: 'quotes',
      draft: {
        title: `${plural(o.missedOffers, 'load offer', 'load offers')} expired without an answer`,
        whatHappened: `You did not accept or pass on ${plural(o.missedOffers, 'offer')} before the deadline this period.`,
        whyItMatters: 'Shippers notice unanswered offers and may move you down their offer order.',
        rootCause: null,
        recommendation: 'Check new requests daily and pass quickly on the ones you cannot take.',
      },
    });
  }
  const ot = o.onTimePct;
  if (
    o.delivered >= MIN_DELIVERIES &&
    ot.current != null &&
    ot.previous != null &&
    Math.abs(ot.current - ot.previous) >= 10
  ) {
    const down = ot.current < ot.previous;
    out.push({
      code: down ? 'ON_TIME_DROP' : 'ON_TIME_UP',
      category: 'performance',
      severity: down ? 'HIGH' : 'LOW',
      positive: !down,
      metric: { label: 'delivered on time', value: `${ot.current}%` },
      comparison: { label: 'On-time delivery', current: ot.current, previous: ot.previous, unit: 'pct', better: 'up' },
      facts: [
        { label: 'On time now', value: `${ot.current}%` },
        { label: 'On time before', value: `${ot.previous}%` },
        { label: 'Deliveries', value: String(o.delivered) },
      ],
      sampleSize: plural(o.delivered, 'delivery', 'deliveries'),
      period,
      target: 'shipments',
      draft: {
        title: down
          ? `On-time delivery fell from ${ot.previous}% to ${ot.current}%`
          : `On-time delivery rose from ${ot.previous}% to ${ot.current}%`,
        whatHappened: `${ot.current}% of ${o.delivered} deliveries this period arrived by the promised ETA, against ${ot.previous}% before.`,
        whyItMatters: 'Shippers rank carriers on on-time delivery when they award loads.',
        rootCause: null,
        recommendation: down
          ? 'Review the late trips and plan more realistic ETAs at loading.'
          : 'Keep the same planning on your busiest lanes.',
      },
    });
  }
  const cp = o.completionPct;
  if (cp.current != null && cp.current < 90 && o.delivered >= MIN_DELIVERIES) {
    out.push({
      code: 'COMPLETION_LOW',
      category: 'performance',
      severity: 'MEDIUM',
      metric: { label: 'of won trips completed', value: `${cp.current}%` },
      ...(cp.previous != null
        ? {
            comparison: {
              label: 'Trip completion',
              current: cp.current,
              previous: cp.previous,
              unit: 'pct' as const,
              better: 'up' as const,
            },
          }
        : {}),
      facts: [
        { label: 'Completion', value: `${cp.current}%` },
        { label: 'Deliveries', value: String(o.delivered) },
      ],
      sampleSize: plural(o.delivered, 'delivery', 'deliveries'),
      period,
      target: 'shipments',
      draft: {
        title: `Only ${cp.current}% of won trips were completed`,
        whatHappened: 'Some trips you won were cancelled after award instead of being delivered.',
        whyItMatters: 'Dropped trips damage your reliability with shippers.',
        rootCause: null,
        recommendation: 'Confirm truck availability before you accept or quote.',
      },
    });
  }
  return out;
}

export const CARRIER_WORDING_PROMPT = `You polish insight text for a trucking company's (carrier's) dashboard in India. The user message is a JSON list. Each item has a code, "figures" computed from this carrier's own records, and a "draft" with title, whatHappened, whyItMatters, recommendation and rootCause.

Rewrite each draft so it reads clearly to a fleet owner. Return every item with the same code.
Rules:
- Use ONLY numbers that appear in that item's figures or draft. Never calculate, estimate, round differently or add numbers.
- title: one sentence, at most 90 characters. whatHappened: at most 2 sentences of facts. whyItMatters: 1 sentence on cash, cost or reliability impact. recommendation: 1 specific action in the app.
- rootCause: if the draft rootCause is empty, return an empty string. Otherwise restate it; never invent a cause.
- Write rupees in Indian style with commas, for example ₹4,12,000. No lakh or crore words.
- Never mention other carriers, competitors, who won a load, or a shipper's budget. Never suggest a price to quote.`;
