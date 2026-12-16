import { prisma } from '../../lib/prisma';
import { latestReasons } from '../trips/trip-reason.service';
import { DAY_MS } from '../../constants/time.constants';
import { toNumber } from '../../utils/number.utils';
import { listApprovals } from '../approvals/approval.service';
import { expiringSoon } from '../masters/rate-card.service';
import { avg, pct } from './insight.utils';
import { HOUR_MS, tripHealth } from './trip-health';
import {
  compare,
  inWindow,
  laneName,
  periodWindows,
  round1,
  rupees,
  sum,
  trendBuckets,
  type Granularity,
  type IntelligencePeriod,
} from './intelligence.utils';

/**
 * Shipper AI insights page: every figure here is computed by fixed rules from this shipper's own records.
 * No AI is involved; the AI only words the insights and reports built on top of these figures.
 */

// ON_HOLD = on the road with a reported problem; still active, and can be late.
const ACTIVE = ['AWARDED', 'SOURCING_TRUCK', 'TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD'] as const;

const loadTrips = (shipperId: string, since: Date) =>
  prisma.trip.findMany({
    where: {
      shipperId,
      OR: [
        { createdAt: { gte: since } },
        { awardedAt: { gte: since } },
        { deliveredAt: { gte: since } },
        { status: { in: [...ACTIVE, 'DELIVERED'] } },
      ],
    },
    include: {
      lane: true,
      carrier: { select: { id: true, name: true } },
      pickupAddress: true,
      dropAddress: true,
      quotes: { where: { isWinner: true }, select: { rateCardLineId: true } },
      invoices: { where: { status: { not: 'REPLACED' } }, select: { freight: true, number: true } },
    },
  });
type Trip = Awaited<ReturnType<typeof loadTrips>>[number];
type Win = { from: Date; to: Date };

const money = (t: Trip) => toNumber(t.awardedAmount) ?? 0;
const onTime = (t: Trip) => !!(t.deliveredAt && t.promisedEta && t.deliveredAt <= t.promisedEta);
const change = (c: { onTimePct: number | null; previousOnTimePct: number | null }) =>
  c.onTimePct != null && c.previousOnTimePct != null ? c.onTimePct - c.previousOnTimePct : Infinity;

export async function shipperIntelligence(shipperId: string, periodKey: IntelligencePeriod, granularity: Granularity) {
  const { period, previous } = periodWindows(periodKey);
  const buckets = trendBuckets(granularity);
  const since = new Date(Math.min(previous.from.getTime(), buckets[0]!.from.getTime()));
  const now = Date.now();

  const [trips, approvals, cards] = await Promise.all([
    loadTrips(shipperId, since),
    listApprovals(shipperId),
    prisma.rateCard.findMany({ where: { shipperId, validTo: { not: null } } }),
  ]);

  // First "loaded" and "reached pickup" events per trip, from the tracking log.
  const events = await prisma.auditLog.findMany({
    where: { tripId: { in: trips.map((t) => t.id) }, action: { in: ['TRACK_LOADED', 'TRACK_REACHED_PICKUP'] } },
    select: { tripId: true, action: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const loadedAt = new Map<string, Date>();
  const reachedAt = new Map<string, Date>();
  for (const e of events) {
    const m = e.action === 'TRACK_LOADED' ? loadedAt : reachedAt;
    if (e.tripId && !m.has(e.tripId)) m.set(e.tripId, e.createdAt);
  }
  const transitHours = (t: Trip) => {
    const l = loadedAt.get(t.id);
    return l && t.deliveredAt ? (t.deliveredAt.getTime() - l.getTime()) / HOUR_MS : null;
  };

  const awardedIn = (w: Win) => trips.filter((t) => t.status !== 'CANCELLED' && inWindow(t.awardedAt, w));
  const deliveredIn = (w: Win) => trips.filter((t) => inWindow(t.deliveredAt, w));
  const onTimePct = (rows: Trip[]) => {
    const m = rows.filter((t) => t.promisedEta);
    return pct(m.filter(onTime).length, m.length);
  };

  /** The headline figures of one window. */
  const windowFigures = (w: Win) => {
    const awarded = awardedIn(w);
    const delivered = deliveredIn(w);
    const spend = sum(awarded.map(money));
    const budgeted = awarded.filter((t) => t.budget != null);
    const weighed = awarded.filter((t) => t.weightKg != null && toNumber(t.weightKg)! > 0);
    const tonnes = sum(weighed.map((t) => toNumber(t.weightKg)! / 1000));
    const contract = awarded.filter((t) => t.quotes.some((q) => q.rateCardLineId));
    const pickups = trips.filter((t) => inWindow(reachedAt.get(t.id), w) && t.reportingAt);
    return {
      shipments: trips.filter((t) => inWindow(t.createdAt, w)).length,
      awarded: awarded.length,
      delivered: delivered.length,
      onTimePct: onTimePct(delivered),
      avgTransitHours: avg(delivered.map(transitHours).filter((x): x is number => x != null)),
      pickupOnTimePct: pct(pickups.filter((t) => reachedAt.get(t.id)! <= t.reportingAt!).length, pickups.length),
      pickupsMeasured: pickups.length,
      spend: rupees(spend),
      budget: budgeted.length ? rupees(sum(budgeted.map((t) => toNumber(t.budget)!))) : null,
      budgetedSpend: budgeted.length ? rupees(sum(budgeted.map(money))) : null,
      costPerShipment: awarded.length ? rupees(spend / awarded.length) : null,
      costPerTonne: tonnes > 0 ? rupees(sum(weighed.map(money)) / tonnes) : null,
      tonnes: round1(tonnes),
      contractSpend: rupees(sum(contract.map(money))),
      contractShipments: contract.length,
      spotSpend: rupees(spend - sum(contract.map(money))),
      spotShipments: awarded.length - contract.length,
    };
  };
  const cur = windowFigures(period);
  const prev = windowFigures(previous);

  // Active shipments by the fixed health rule.
  const active = trips.filter((t) => (ACTIVE as readonly string[]).includes(t.status));
  const health = active.map((t) => ({ t, h: tripHealth(t, now) }));
  const late = health.filter((x) => x.h.health !== 'on-track');
  const podsPending = trips.filter((t) => t.status === 'DELIVERED');
  const oldestPod = podsPending.length
    ? round1(Math.max(...podsPending.map((t) => (t.deliveredAt ? (now - t.deliveredAt.getTime()) / DAY_MS : 0))))
    : null;
  const rateCardsExpiring = cards.filter(expiringSoon).length;

  // This period's shipments, one status bucket each (cancelled ones are left out).
  const DONE = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'];
  const delayedIds = new Set(health.filter((x) => x.h.health === 'delayed').map((x) => x.t.id));
  const statusBreakdown = { delivered: 0, inTransit: 0, delayed: 0, pending: 0, total: 0 };
  for (const t of trips) {
    if (t.status === 'CANCELLED' || !inWindow(t.createdAt, period)) continue;
    const k = DONE.includes(t.status)
      ? 'delivered'
      : delayedIds.has(t.id)
        ? 'delayed'
        : t.status === 'IN_TRANSIT'
          ? 'inTransit'
          : 'pending';
    statusBreakdown[k] += 1;
    statusBreakdown.total += 1;
  }

  // Lane delivery performance and lane spend (this period).
  const laneRows = new Map<string, { lane: string; delivered: Trip[]; awarded: Trip[] }>();
  const laneRow = (t: Trip) => {
    const k = laneName(t);
    const r = laneRows.get(k) ?? { lane: k, delivered: [], awarded: [] };
    laneRows.set(k, r);
    return r;
  };
  for (const t of deliveredIn(period)) laneRow(t).delivered.push(t);
  for (const t of awardedIn(period)) laneRow(t).awarded.push(t);
  const lanes = [...laneRows.values()];

  // Carriers: spend this period, on-time now against the previous window.
  const carrierRows = new Map<
    string,
    { carrier: string; awarded: Trip[]; deliveredNow: Trip[]; deliveredBefore: Trip[] }
  >();
  const carrierRow = (t: Trip) => {
    const r = carrierRows.get(t.carrier!.id) ?? {
      carrier: t.carrier!.name,
      awarded: [],
      deliveredNow: [],
      deliveredBefore: [],
    };
    carrierRows.set(t.carrier!.id, r);
    return r;
  };
  for (const t of awardedIn(period)) if (t.carrier) carrierRow(t).awarded.push(t);
  for (const t of deliveredIn(period)) if (t.carrier) carrierRow(t).deliveredNow.push(t);
  for (const t of deliveredIn(previous)) if (t.carrier) carrierRow(t).deliveredBefore.push(t);
  const carriers = [...carrierRows.values()];

  // Offer acceptance per carrier: every offer or quote request sent in this period and how it ended.
  const offers = await prisma.quote.findMany({
    where: {
      trip: { shipperId },
      OR: [
        { offeredAt: { gte: period.from, lt: period.to } },
        { offeredAt: null, createdAt: { gte: period.from, lt: period.to } },
      ],
    },
    select: { status: true, isWinner: true, amount: true, carrier: { select: { name: true } } },
  });
  const acceptance = new Map<
    string,
    { carrier: string; offers: number; accepted: number; declined: number; expired: number }
  >();
  for (const q of offers) {
    const r = acceptance.get(q.carrier.name) ?? {
      carrier: q.carrier.name,
      offers: 0,
      accepted: 0,
      declined: 0,
      expired: 0,
    };
    r.offers += 1;
    if (q.status === 'DECLINED') r.declined += 1;
    else if (q.status === 'EXPIRED') r.expired += 1;
    else if (q.isWinner || q.amount != null) r.accepted += 1;
    acceptance.set(q.carrier.name, r);
  }

  // Invoiced freight that differs from the agreed amount.
  const discrepancies = awardedIn(period)
    .flatMap((t) => {
      const inv = t.invoices[0];
      if (!inv || t.awardedAmount == null) return [];
      const diff = toNumber(inv.freight)! - money(t);
      return Math.abs(diff) >= 1
        ? [
            {
              shipment: t.number,
              tripId: t.id,
              carrier: t.carrier?.name ?? null,
              agreed: rupees(money(t)),
              invoiced: rupees(toNumber(inv.freight)),
              difference: rupees(diff),
            },
          ]
        : [];
    })
    .sort((a, b) => Math.abs(b.difference!) - Math.abs(a.difference!));

  // Trends by week or month; carrier on-time for the 3 carriers with the most deliveries.
  const span = { from: buckets[0]!.from, to: buckets[buckets.length - 1]!.to };
  const counts = new Map<string, { carrier: string; n: number }>();
  for (const t of trips)
    if (t.carrier && inWindow(t.deliveredAt, span)) {
      const c = counts.get(t.carrier.id) ?? { carrier: t.carrier.name, n: 0 };
      c.n += 1;
      counts.set(t.carrier.id, c);
    }
  const top = [...counts.entries()]
    .map(([id, c]) => ({ id, ...c }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 3);
  const trend = buckets.map((b) => {
    const delivered = deliveredIn(b);
    return {
      label: b.label,
      shipments: trips.filter((t) => inWindow(t.createdAt, b)).length,
      delivered: delivered.length,
      onTimePct: onTimePct(delivered),
      spend: rupees(sum(awardedIn(b).map(money))),
    };
  });

  const attention = late
    .sort((a, b) => (a.h.due ?? Infinity) - (b.h.due ?? Infinity))
    .slice(0, 8);
  const reasons = await latestReasons(attention.map(({ t }) => t.id));

  return {
    period: { key: period.key, label: period.label, from: period.from, to: period.to },
    granularity,
    kpis: {
      shipments: compare(cur.shipments, prev.shipments),
      onTimePct: compare(cur.onTimePct, prev.onTimePct),
      spend: compare(cur.spend, prev.spend),
      attention: late.length + approvals.length + podsPending.length + rateCardsExpiring,
      attentionParts: {
        delayedOrAtRisk: late.length,
        approvals: approvals.length,
        podsPending: podsPending.length,
        rateCardsExpiring,
      },
    },
    operational: {
      statusBreakdown,
      active: active.length,
      delayed: health.filter((x) => x.h.health === 'delayed').length,
      atRisk: health.filter((x) => x.h.health === 'at-risk').length,
      attentionTrips: attention.map(({ t, h }) => ({
          tripId: t.id,
          shipment: t.number,
          lane: laneName(t),
          carrier: t.carrier?.name ?? null,
          health: h.health,
          reasons: h.reasons,
          hoursLate: h.due != null && h.due < now ? round1((now - h.due) / HOUR_MS) : null,
          /** The carrier's latest reason (own words), or null when it has not given one. */
          carrierReason: reasons.get(t.id)?.carrier ?? null,
        })),
      avgTransitHours: compare(cur.avgTransitHours, prev.avgTransitHours),
      pickupOnTimePct: compare(cur.pickupOnTimePct, prev.pickupOnTimePct),
      pickupsMeasured: cur.pickupsMeasured,
      deliveryOnTimePct: compare(cur.onTimePct, prev.onTimePct),
      delivered: cur.delivered,
      podsPending: { count: podsPending.length, oldestDays: oldestPod },
      carrierChanges: carriers
        .filter((c) => c.deliveredNow.length > 0)
        .map((c) => ({
          carrier: c.carrier,
          delivered: c.deliveredNow.length,
          onTimePct: onTimePct(c.deliveredNow),
          previousOnTimePct: onTimePct(c.deliveredBefore),
        }))
        // Biggest drop in on-time first; carriers without a comparison last.
        .sort((a, b) => change(a) - change(b)),
      carrierAcceptance: [...acceptance.values()]
        .map((r) => {
          const answered = r.accepted + r.declined + r.expired;
          return {
            ...r,
            acceptancePct: pct(r.accepted, answered),
            rejectionPct: pct(r.declined + r.expired, answered),
          };
        })
        .sort((a, b) => b.offers - a.offers)
        .slice(0, 8),
      lanes: lanes
        .filter((l) => l.delivered.length > 0)
        .sort((a, b) => b.delivered.length - a.delivered.length)
        .slice(0, 8)
        .map((l) => ({
          lane: l.lane,
          delivered: l.delivered.length,
          onTimePct: onTimePct(l.delivered),
          avgTransitHours: avg(l.delivered.map(transitHours).filter((x): x is number => x != null)),
        })),
    },
    financial: {
      spend: compare(cur.spend, prev.spend),
      budget: cur.budget,
      budgetedSpend: cur.budgetedSpend,
      costPerShipment: compare(cur.costPerShipment, prev.costPerShipment),
      costPerTonne: compare(cur.costPerTonne, prev.costPerTonne),
      tonnes: cur.tonnes,
      contract: { spend: cur.contractSpend, shipments: cur.contractShipments },
      spot: { spend: cur.spotSpend, shipments: cur.spotShipments },
      lanes: lanes
        .filter((l) => l.awarded.length > 0)
        .map((l) => {
          const withBudget = l.awarded.filter((t) => t.budget != null);
          return {
            lane: l.lane,
            shipments: l.awarded.length,
            spend: rupees(sum(l.awarded.map(money))),
            budget: withBudget.length ? rupees(sum(withBudget.map((t) => toNumber(t.budget)!))) : null,
          };
        })
        .sort((a, b) => b.spend! - a.spend!)
        .slice(0, 8),
      carriers: carriers
        .filter((c) => c.awarded.length > 0)
        .map((c) => ({ carrier: c.carrier, shipments: c.awarded.length, spend: rupees(sum(c.awarded.map(money))) }))
        .sort((a, b) => b.spend! - a.spend!)
        .slice(0, 8),
      discrepancies: {
        count: discrepancies.length,
        total: rupees(sum(discrepancies.map((d) => d.difference!))),
        rows: discrepancies.slice(0, 5),
      },
    },
    trends: {
      buckets: trend,
      carriers: top.map(({ id, carrier }) => ({
        carrier,
        onTimePct: buckets.map((b) => onTimePct(deliveredIn(b).filter((t) => t.carrierId === id))),
      })),
    },
  };
}
