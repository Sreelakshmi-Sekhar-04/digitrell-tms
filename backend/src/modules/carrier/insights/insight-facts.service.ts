import { prisma } from '../../../lib/prisma';
import { DAY_MS } from '../../../constants/time.constants';
import { toNumber } from '../../../utils/number.utils';
import { periodOf } from '../../insights/insight.service';
import { pendingInvoiceApprovals } from '../execution/invoice.service';
import { BUSY } from '../fleet/fleet.constants';
import { OPEN } from '../loads/load.constants';

const IDLE_DAYS = 7;
const DOC_DAYS = 30;
const rupees = (n: number) => Math.round(n);
const days1 = (n: number) => Math.round(n * 10) / 10;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

const DOC_LABEL: Record<string, string> = {
  rcExpiry: 'RC',
  insuranceExpiry: 'Insurance',
  permitExpiry: 'Permit',
  fitnessExpiry: 'Fitness certificate',
  pucExpiry: 'PUC',
};

/** Quote outcome from this carrier's own row only: never who won, never another carrier's price. */
function outcome(
  q: {
    status: string;
    isWinner: boolean;
    amount: unknown;
    trip: { carrierId: string | null; cancelledAt: Date | null };
  },
  me: string,
) {
  if (q.isWinner) return 'won';
  if (q.status === 'DECLINED' || q.status === 'EXPIRED') return 'passed';
  if (q.amount == null || q.trip.cancelledAt) return 'other';
  if (q.status === 'LOST' || q.status === 'WITHDRAWN') return 'lost';
  if (q.status === 'QUOTED' && q.trip.carrierId && q.trip.carrierId !== me) return 'lost';
  return 'other';
}

/**
 * The whole carrier AI prompt input: compact figures computed by fixed rules from THIS carrier's own records.
 * No user names, phone numbers, emails or driver names; no shipper budget; no other carrier's data.
 */
export async function buildCarrierFacts(carrierId: string) {
  const now = Date.now();
  const cur = periodOf('month');
  const prev = periodOf('last-month');

  const [quotes, openQuotes, trucks, drivers, truckTrips, delivered, invoices, monthTrips] = await Promise.all([
    prisma.quote.findMany({
      where: { carrierId, createdAt: { gte: new Date(now - 60 * DAY_MS) } },
      select: {
        status: true,
        isWinner: true,
        amount: true,
        createdAt: true,
        quotedAt: true,
        trip: {
          select: {
            carrierId: true,
            cancelledAt: true,
            pickupAddress: { select: { city: true } },
            dropAddress: { select: { city: true } },
            lane: { select: { origin: true, destination: true } },
          },
        },
      },
    }),
    prisma.quote.findMany({
      where: {
        carrierId,
        status: 'REQUESTED',
        offeredAt: { not: null },
        OR: [{ respondBy: null }, { respondBy: { gt: new Date(now) } }],
        trip: { status: { in: [...OPEN] }, cancelledAt: null },
      },
      select: { respondBy: true, trip: { select: { truckType: true } } },
    }),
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
    prisma.trip.findMany({
      where: { carrierId, truckId: { not: null }, status: { not: 'CANCELLED' } },
      select: { truckId: true, status: true, deliveredAt: true, pickupDate: true, createdAt: true },
    }),
    prisma.trip.findMany({
      where: { carrierId, status: 'DELIVERED' },
      select: { id: true, deliveredAt: true, awardedAmount: true },
    }),
    prisma.invoice.findMany({
      where: { carrierId, status: { in: ['RECEIVED', 'APPROVED', 'QUERIED'] } },
      select: { status: true, total: true, dueDate: true },
    }),
    prisma.trip.findMany({
      where: { carrierId, deliveredAt: { gte: prev.from, lt: cur.to } },
      select: { deliveredAt: true, promisedEta: true, podAcceptedAt: true },
    }),
  ]);

  // Quotes: last 30 days against the 30 before.
  const since30 = now - 30 * DAY_MS;
  const stamp = (q: (typeof quotes)[number]) => (q.quotedAt ?? q.createdAt).getTime();
  const quoteStats = (rows: typeof quotes) => {
    const c = { sent: 0, won: 0, lost: 0, passed: 0 };
    for (const q of rows) {
      const o = outcome(q, carrierId);
      if (q.amount != null) c.sent++;
      if (o === 'won' || o === 'lost' || o === 'passed') c[o]++;
    }
    return { ...c, winRatePct: pct(c.won, c.won + c.lost) };
  };
  const recent = quotes.filter((q) => stamp(q) >= since30);
  const earlier = quotes.filter((q) => stamp(q) < since30);

  const lanes = new Map<string, { quotes: number; won: number; lost: number; wonAmts: number[]; lostAmts: number[] }>();
  for (const q of recent) {
    const from = q.trip.pickupAddress?.city ?? q.trip.lane?.origin;
    const to = q.trip.dropAddress?.city ?? q.trip.lane?.destination;
    if (!from || !to || q.amount == null) continue;
    const l = lanes.get(`${from} → ${to}`) ?? { quotes: 0, won: 0, lost: 0, wonAmts: [], lostAmts: [] };
    l.quotes++;
    const o = outcome(q, carrierId);
    if (o === 'won') l.won++, l.wonAmts.push(toNumber(q.amount)!);
    if (o === 'lost') l.lost++, l.lostAmts.push(toNumber(q.amount)!);
    lanes.set(`${from} → ${to}`, l);
  }
  const byLane = [...lanes.entries()]
    .sort((a, b) => b[1].quotes - a[1].quotes)
    .slice(0, 6)
    .map(([lane, l]) => {
      const w = avg(l.wonAmts);
      const x = avg(l.lostAmts);
      return {
        lane,
        quotes: l.quotes,
        won: l.won,
        lost: l.lost,
        avgWonQuote: w == null ? null : rupees(w),
        avgLostQuote: x == null ? null : rupees(x),
        lostVsWonPct: w && x != null ? Math.round(((x - w) / w) * 100) : null,
      };
    });

  // Open requests.
  const open = {
    count: openQuotes.length,
    closingWithin24h: openQuotes.filter((q) => q.respondBy && q.respondBy.getTime() <= now + DAY_MS).length,
  };

  // Fleet.
  const busyIds = new Set(
    truckTrips.filter((t) => (BUSY as readonly string[]).includes(t.status)).map((t) => t.truckId),
  );
  const lastUse = new Map<string, number>();
  for (const t of truckTrips) {
    const at = (t.deliveredAt ?? t.pickupDate ?? t.createdAt).getTime();
    lastUse.set(t.truckId!, Math.max(lastUse.get(t.truckId!) ?? 0, at));
  }
  const idle = trucks
    .filter((t) => !busyIds.has(t.id) && lastUse.has(t.id))
    .map((t) => ({ truck: t.number, truckType: t.truckType, idleDays: days1((now - lastUse.get(t.id)!) / DAY_MS) }))
    .filter((t) => t.idleDays >= IDLE_DAYS)
    .sort((a, b) => b.idleDays - a.idleDays);
  const idleTypes = new Set(idle.map((t) => t.truckType));
  const fleet = {
    activeTrucks: trucks.length,
    busy: trucks.filter((t) => busyIds.has(t.id)).length,
    freeToday: trucks.filter((t) => !busyIds.has(t.id)).length,
    idleOverDays: IDLE_DAYS,
    idleTrucks: idle.slice(0, 6),
    idleTruckCount: idle.length,
    openRequestsMatchingIdleTrucks: [...idleTypes]
      .map((type) => ({
        truckType: type,
        idleTrucks: idle.filter((t) => t.truckType === type).length,
        openRequests: openQuotes.filter((q) => q.trip.truckType === type).length,
      }))
      .filter((x) => x.openRequests > 0),
  };

  // Documents expiring within 30 days (or already expired). Trucks by registration; drivers anonymous.
  const left = (d: Date | null) => (d ? Math.ceil((d.getTime() - now) / DAY_MS) : null);
  const docs: { document: string; truck?: string; daysLeft: number }[] = [];
  for (const t of trucks)
    for (const k of Object.keys(DOC_LABEL)) {
      const n = left(t[k as keyof typeof t] as Date | null);
      if (n != null && n <= DOC_DAYS) docs.push({ document: DOC_LABEL[k], truck: t.number, daysLeft: n });
    }
  for (const d of drivers) {
    const n = left(d.licenceExpiry);
    if (n != null && n <= DOC_DAYS) docs.push({ document: 'Driver licence', daysLeft: n });
  }
  docs.sort((a, b) => a.daysLeft - b.daysLeft);

  // Delivered trips with no POD photo uploaded.
  const photos = delivered.length
    ? await prisma.fileUpload.findMany({
        where: { ownerType: 'TRIP_POD', docKey: 'POD', replacedAt: null, ownerId: { in: delivered.map((t) => t.id) } },
        select: { ownerId: true },
      })
    : [];
  const hasPod = new Set(photos.map((p) => p.ownerId));
  const noPod = delivered.filter((t) => !hasPod.has(t.id));
  const podsMissing = {
    count: noPod.length,
    oldestDeliveredDaysAgo: noPod.length
      ? days1(Math.max(...noPod.map((t) => (t.deliveredAt ? (now - t.deliveredAt.getTime()) / DAY_MS : 0))))
      : null,
    awardedAmountHeldUp: rupees(noPod.reduce((s, t) => s + (toNumber(t.awardedAmount) ?? 0), 0)),
  };

  // Invoices: unpaid and overdue.
  const unpaid = invoices.filter((i) => i.status !== 'QUERIED');
  const overdue = unpaid.filter((i) => i.dueDate.getTime() < now);
  const invoicesFacts = {
    unpaidCount: unpaid.length,
    unpaidAmount: rupees(unpaid.reduce((s, i) => s + toNumber(i.total)!, 0)),
    overdueCount: overdue.length,
    overdueAmount: rupees(overdue.reduce((s, i) => s + toNumber(i.total)!, 0)),
    oldestDaysOverdue: overdue.length
      ? days1(Math.max(...overdue.map((i) => (now - i.dueDate.getTime()) / DAY_MS)))
      : null,
    queriedByShipperCount: invoices.filter((i) => i.status === 'QUERIED').length,
    queriedAmount: rupees(invoices.filter((i) => i.status === 'QUERIED').reduce((s, i) => s + toNumber(i.total)!, 0)),
  };

  // Own delivery performance, this month against last.
  const perf = (from: Date, to: Date, label: string) => {
    const rows = monthTrips.filter((t) => t.deliveredAt && t.deliveredAt >= from && t.deliveredAt < to);
    const measured = rows.filter((t) => t.promisedEta);
    const pod = rows
      .filter((t) => t.podAcceptedAt)
      .map((t) => (t.podAcceptedAt!.getTime() - t.deliveredAt!.getTime()) / DAY_MS);
    const a = avg(pod);
    return {
      period: label,
      delivered: rows.length,
      onTimePct: pct(measured.filter((t) => t.deliveredAt! <= t.promisedEta!).length, measured.length),
      avgPodDays: a == null ? null : days1(a),
    };
  };

  return {
    quotesLast30Days: quoteStats(recent),
    quotesPrevious30Days: quoteStats(earlier),
    byLaneLast30Days: byLane,
    openQuoteRequests: open,
    fleet,
    documentsExpiringWithin30Days: docs.slice(0, 10),
    deliveredWithoutPod: podsMissing,
    invoices: invoicesFacts,
    thisMonth: perf(cur.from, cur.to, cur.label),
    lastMonth: perf(prev.from, prev.to, prev.label),
  };
}

/** Today's summary: open requests, today's pickups, deliveries and in-transit, approvals waiting, PODs to upload. */
export async function buildTodayFacts(carrierId: string) {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + DAY_MS);
  const [f, trips, approvals] = await Promise.all([
    buildCarrierFacts(carrierId),
    prisma.trip.findMany({
      where: { carrierId, status: { in: ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT'] } },
      select: { status: true, pickupDate: true, promisedEta: true },
    }),
    pendingInvoiceApprovals(carrierId),
  ]);
  const inTransit = trips.filter((t) => t.status === 'IN_TRANSIT');
  return {
    openQuoteRequests: f.openQuoteRequests,
    tripsToPickUpToday: trips.filter((t) => t.status !== 'IN_TRANSIT' && t.pickupDate && t.pickupDate < end).length,
    tripsInTransit: inTransit.length,
    tripsDueToDeliverToday: inTransit.filter((t) => t.promisedEta && t.promisedEta >= start && t.promisedEta < end)
      .length,
    approvalsWaiting: approvals.length,
    podsToUpload: f.deliveredWithoutPod.count,
  };
}

/** Why am I losing quotes: this carrier's own win rate and its own won against lost quote gap per lane. */
export async function buildQuoteFacts(carrierId: string) {
  const f = await buildCarrierFacts(carrierId);
  return { last30Days: f.quotesLast30Days, previous30Days: f.quotesPrevious30Days, byLane: f.byLaneLast30Days };
}

/** Trucks idle 7 days or more, and the open requests that match their type. */
export async function buildIdleTruckFacts(carrierId: string) {
  return { fleet: (await buildCarrierFacts(carrierId)).fleet };
}

/** Money held up: delivered trips without POD, unpaid and overdue invoices, queried invoices. */
export async function buildMoneyFacts(carrierId: string) {
  const f = await buildCarrierFacts(carrierId);
  return { deliveredWithoutPod: f.deliveredWithoutPod, invoices: f.invoices };
}
