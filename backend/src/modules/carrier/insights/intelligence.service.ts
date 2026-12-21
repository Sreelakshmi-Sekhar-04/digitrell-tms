import { prisma } from '../../../lib/prisma';
import { DAY_MS } from '../../../constants/time.constants';
import { toNumber } from '../../../utils/number.utils';
import { pct } from '../../insights/insight.utils';
import { HOUR_MS, tripHealth } from '../../insights/trip-health';
import { latestReasons } from '../../trips/trip-reason.service';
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
} from '../../insights/intelligence.utils';

/**
 * Carrier AI insights page: figures from THIS carrier's own trips, fleet, invoices and driver money only.
 * Never another carrier's data, who else quoted, or the shipper's budget (budget is never selected).
 */

const ACTIVE = ['AWARDED', 'SOURCING_TRUCK', 'TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT'] as const;
const OPEN_INVOICE = ['RECEIVED', 'APPROVED', 'QUERIED'];
const IDLE_DAYS = 7;
const DOC_DAYS = 30;

const loadTrips = (carrierId: string, since: Date) =>
  prisma.trip.findMany({
    where: {
      carrierId,
      OR: [
        { awardedAt: { gte: since } },
        { deliveredAt: { gte: since } },
        { cancelledAt: { gte: since } },
        { status: { in: [...ACTIVE] } },
      ],
    },
    select: {
      id: true,
      number: true,
      status: true,
      truckId: true,
      driverId: true,
      awardedAt: true,
      awardedAmount: true,
      pickupDate: true,
      promisedEta: true,
      eta: true,
      lastUpdateAt: true,
      deliveredAt: true,
      cancelledAt: true,
      lane: { select: { origin: true, destination: true } },
      pickupAddress: { select: { city: true } },
      dropAddress: { select: { city: true } },
      driverSettlements: { select: { status: true, expenseTotal: true, settledAt: true } },
      shipper: { select: { name: true } },
    },
  });
type Trip = Awaited<ReturnType<typeof loadTrips>>[number];
type Win = { from: Date; to: Date };

const revenue = (t: Trip) => toNumber(t.awardedAmount) ?? 0;
const onTime = (t: Trip) => !!(t.deliveredAt && t.promisedEta && t.deliveredAt <= t.promisedEta);
const isActive = (t: Trip) => (ACTIVE as readonly string[]).includes(t.status);

export async function carrierIntelligence(carrierId: string, periodKey: IntelligencePeriod, granularity: Granularity) {
  const { period, previous } = periodWindows(periodKey);
  const buckets = trendBuckets(granularity);
  const since = new Date(Math.min(previous.from.getTime(), buckets[0]!.from.getTime(), Date.now() - 60 * DAY_MS));
  const now = Date.now();

  const [trips, trucks, drivers, invoices, advances, openSettlements] = await Promise.all([
    loadTrips(carrierId, since),
    prisma.truck.findMany({
      where: { carrierId, isActive: true },
      select: {
        id: true,
        number: true,
        truckType: true,
        rcExpiry: true,
        insuranceExpiry: true,
        permitExpiry: true,
        fitnessExpiry: true,
        pucExpiry: true,
      },
    }),
    prisma.driver.findMany({ where: { carrierId, isActive: true }, select: { licenceExpiry: true } }),
    prisma.invoice.findMany({
      where: { carrierId, status: { in: OPEN_INVOICE } },
      select: { total: true, dueDate: true },
    }),
    prisma.driverAdvance.findMany({
      where: { carrierId, status: 'PAID', paidAt: { gte: since } },
      select: { kind: true, amount: true, paidAt: true },
    }),
    prisma.driverSettlement.findMany({
      where: { carrierId, status: { not: 'SETTLED' }, trip: { deliveredAt: { not: null } } },
      select: { balance: true },
    }),
  ]);

  const loaded = await prisma.auditLog.findMany({
    where: { tripId: { in: trips.map((t) => t.id) }, action: 'TRACK_LOADED' },
    select: { tripId: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const loadedAt = new Map<string, Date>();
  for (const e of loaded) if (e.tripId && !loadedAt.has(e.tripId)) loadedAt.set(e.tripId, e.createdAt);

  /** When a truck was busy on a trip: loaded (else pickup date, else award) until delivered (or now while running). */
  const busy = (t: Trip) => {
    const start = loadedAt.get(t.id) ?? t.pickupDate ?? t.awardedAt;
    const end = t.deliveredAt ?? (isActive(t) ? new Date(now) : null);
    return start && end && end > start ? { start: start.getTime(), end: end.getTime() } : null;
  };
  const utilisation = (w: Win) => {
    const to = Math.min(w.to.getTime(), now);
    const len = to - w.from.getTime();
    if (!trucks.length || len <= 0) return null;
    const ids = new Set(trucks.map((t) => t.id));
    let busyMs = 0;
    for (const truck of ids) {
      // Merge overlapping trips of one truck so a day is never counted twice.
      const spans = trips
        .filter((t) => t.truckId === truck)
        .map(busy)
        .filter((s): s is { start: number; end: number } => !!s)
        .map((s) => ({ start: Math.max(s.start, w.from.getTime()), end: Math.min(s.end, to) }))
        .filter((s) => s.end > s.start)
        .sort((a, b) => a.start - b.start);
      let cursor = 0;
      for (const s of spans) {
        const from = Math.max(s.start, cursor);
        if (s.end > from) busyMs += s.end - from;
        cursor = Math.max(cursor, s.end);
      }
    }
    return pct(busyMs, len * ids.size);
  };

  const awardedIn = (w: Win) => trips.filter((t) => inWindow(t.awardedAt, w) && t.status !== 'CANCELLED');
  const deliveredIn = (w: Win) => trips.filter((t) => inWindow(t.deliveredAt, w));
  const onTimePct = (rows: Trip[]) => {
    const m = rows.filter((t) => t.promisedEta);
    return pct(m.filter(onTime).length, m.length);
  };
  const completionPct = (w: Win) => {
    const done = deliveredIn(w).length;
    const dropped = trips.filter((t) => t.awardedAt && inWindow(t.cancelledAt, w)).length;
    return pct(done, done + dropped);
  };
  const advancesIn = (w: Win) =>
    sum(
      advances.filter((a) => inWindow(a.paidAt, w)).map((a) => (a.kind === 'REVERSAL' ? -1 : 1) * toNumber(a.amount)!),
    );

  const windowFigures = (w: Win) => {
    const awarded = awardedIn(w);
    const rev = sum(awarded.map(revenue));
    const delivered = deliveredIn(w);
    return {
      trips: awarded.length,
      delivered: delivered.length,
      completionPct: completionPct(w),
      onTimePct: onTimePct(delivered),
      revenue: rupees(rev),
      revenuePerTrip: awarded.length ? rupees(rev / awarded.length) : null,
      utilisationPct: utilisation(w),
      advancesPaid: rupees(advancesIn(w)),
    };
  };
  const cur = windowFigures(period);
  const prev = windowFigures(previous);

  // Fleet now.
  const running = trips.filter(isActive);
  const health = running.map((t) => ({ t, h: tripHealth(t, now) }));
  const onTrip = new Set(running.map((t) => t.truckId).filter(Boolean));
  const lastUse = new Map<string, number>();
  for (const t of trips) {
    const b = busy(t);
    if (t.truckId && b) lastUse.set(t.truckId, Math.max(lastUse.get(t.truckId) ?? 0, b.end));
  }
  const DOCS = [
    ['rcExpiry', 'RC'],
    ['insuranceExpiry', 'Insurance'],
    ['permitExpiry', 'Permit'],
    ['fitnessExpiry', 'Fitness'],
    ['pucExpiry', 'PUC'],
  ] as const;
  const daysLeft = (d: Date | null) => (d ? Math.floor((d.getTime() - now) / DAY_MS) : null);
  const docAlerts = trucks
    .flatMap((t) =>
      DOCS.flatMap(([field, label]) => {
        const left = daysLeft(t[field]);
        return left != null && left <= DOC_DAYS ? [{ truck: t.number, document: label, daysLeft: left }] : [];
      }),
    )
    .sort((a, b) => a.daysLeft - b.daysLeft);
  const blocked = new Set(trucks.filter((t) => DOCS.some(([field]) => (daysLeft(t[field]) ?? 1) < 0)).map((t) => t.id));
  const idle = trucks
    .filter((t) => !onTrip.has(t.id))
    .map((t) => ({
      truck: t.number,
      truckType: t.truckType,
      idleDays: lastUse.has(t.id) ? round1((now - lastUse.get(t.id)!) / DAY_MS) : null,
    }))
    .filter((t) => t.idleDays == null || t.idleDays >= IDLE_DAYS)
    .sort((a, b) => (b.idleDays ?? Infinity) - (a.idleDays ?? Infinity));
  const licencesExpiring = drivers.filter((d) => (daysLeft(d.licenceExpiry) ?? Infinity) <= DOC_DAYS).length;
  const driversOnTrip = new Set(running.map((t) => t.driverId).filter(Boolean)).size;
  const attention = health
    .filter((x) => x.h.health !== 'on-track')
    .sort((a, b) => (a.h.due ?? Infinity) - (b.h.due ?? Infinity))
    .slice(0, 8);
  // The shipper's latest reason on each (trips assigned to this carrier only).
  const shipperReasons = await latestReasons(attention.map((x) => x.t.id));
  const [podsPending, advancesWaiting, missedOffers] = await Promise.all([
    prisma.trip.findMany({ where: { carrierId, status: 'DELIVERED' }, select: { deliveredAt: true } }),
    prisma.driverAdvance.count({ where: { carrierId, kind: 'ADVANCE', status: 'PENDING_APPROVAL' } }),
    prisma.quote.count({ where: { carrierId, status: 'EXPIRED', respondBy: { gte: period.from, lt: period.to } } }),
  ]);

  // Money.
  const outstanding = sum(invoices.map((i) => toNumber(i.total)!));
  const overdue = invoices.filter((i) => i.dueDate.getTime() < now);
  const settledTrips = awardedIn(period).filter((t) => t.driverSettlements.some((s) => s.status === 'SETTLED'));
  const recordedExpenses = sum(
    settledTrips.map((t) =>
      sum(t.driverSettlements.filter((s) => s.status === 'SETTLED').map((s) => toNumber(s.expenseTotal)!)),
    ),
  );
  const laneRows = new Map<string, { lane: string; trips: number; revenue: number }>();
  for (const t of awardedIn(period)) {
    const k = laneName(t);
    const r = laneRows.get(k) ?? { lane: k, trips: 0, revenue: 0 };
    r.trips += 1;
    r.revenue += revenue(t);
    laneRows.set(k, r);
  }

  return {
    period: { key: period.key, label: period.label, from: period.from, to: period.to },
    granularity,
    kpis: {
      trips: compare(cur.trips, prev.trips),
      completionPct: compare(cur.completionPct, prev.completionPct),
      revenue: compare(cur.revenue, prev.revenue),
      utilisationPct: compare(cur.utilisationPct, prev.utilisationPct),
    },
    operational: {
      running: running.length,
      delayed: health.filter((x) => x.h.health === 'delayed').length,
      atRisk: health.filter((x) => x.h.health === 'at-risk').length,
      attentionTrips: attention.map(({ t, h }) => ({
          tripId: t.id,
          shipment: t.number,
          lane: laneName(t),
          health: h.health,
          reasons: h.reasons,
          hoursLate: h.due != null && h.due < now ? round1((now - h.due) / HOUR_MS) : null,
          shipper: t.shipper.name,
          shipperReason: shipperReasons.get(t.id)?.shipper ?? null,
        })),
      completionPct: compare(cur.completionPct, prev.completionPct),
      onTimePct: compare(cur.onTimePct, prev.onTimePct),
      delivered: cur.delivered,
      fleet: {
        trucks: trucks.length,
        onTrip: onTrip.size,
        available: trucks.filter((t) => !onTrip.has(t.id) && !blocked.has(t.id)).length,
        blockedByDocuments: blocked.size,
        idleOverDays: IDLE_DAYS,
        idle: idle.slice(0, 8),
        idleCount: idle.length,
        utilisationPct: compare(cur.utilisationPct, prev.utilisationPct),
      },
      documents: {
        withinDays: DOC_DAYS,
        truckAlerts: docAlerts.slice(0, 8),
        truckAlertCount: docAlerts.length,
        licencesExpiring,
      },
      drivers: {
        active: drivers.length,
        onTrip: driversOnTrip,
        available: Math.max(0, drivers.length - driversOnTrip),
      },
      podsPending: {
        count: podsPending.length,
        oldestDays: podsPending.length
          ? round1(Math.max(...podsPending.map((t) => (t.deliveredAt ? (now - t.deliveredAt.getTime()) / DAY_MS : 0))))
          : null,
      },
      missedOffers,
      settlements: {
        advancesWaiting,
        open: openSettlements.length,
        // Open = the driver's trip has been delivered but the settlement is not closed yet.
        balance: rupees(sum(openSettlements.map((s) => toNumber(s.balance)!))),
      },
    },
    financial: {
      revenue: compare(cur.revenue, prev.revenue),
      revenuePerTrip: compare(cur.revenuePerTrip, prev.revenuePerTrip),
      lanes: [...laneRows.values()]
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 8)
        .map((l) => ({ lane: l.lane, trips: l.trips, revenue: rupees(l.revenue) })),
      invoices: {
        outstandingCount: invoices.length,
        outstanding: rupees(outstanding),
        overdueCount: overdue.length,
        overdue: rupees(sum(overdue.map((i) => toNumber(i.total)!))),
      },
      advancesPaid: compare(cur.advancesPaid, prev.advancesPaid),
      // Only trips whose driver settlement is closed have recorded expenses; nothing is estimated.
      recordedExpenses: settledTrips.length
        ? {
            trips: settledTrips.length,
            revenue: rupees(sum(settledTrips.map(revenue))),
            expenses: rupees(recordedExpenses),
            afterExpenses: rupees(sum(settledTrips.map(revenue)) - recordedExpenses),
          }
        : null,
    },
    trends: {
      buckets: buckets.map((b) => {
        const delivered = deliveredIn(b);
        return {
          label: b.label,
          trips: awardedIn(b).length,
          delivered: delivered.length,
          onTimePct: onTimePct(delivered),
          revenue: rupees(sum(awardedIn(b).map(revenue))),
          utilisationPct: utilisation(b),
        };
      }),
    },
  };
}
