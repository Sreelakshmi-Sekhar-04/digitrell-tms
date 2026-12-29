import type { CapacityCommitment } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, conflict, notFound } from '../../errors/http-error';
import { normCity } from '../../constants/city.constants';
import { DAY_MS } from '../../constants/time.constants';
import { isoDate } from '../../utils/format.utils';
import { istToday } from '../../utils/date.utils';
import type { Db } from '../trips/trip.tx';
import { assertListed } from './rate-card.service';
import { parseCommitment, type CommitmentInput } from './capacity.validation';
import type { CapacityPeriod } from './capacity.constants';

/*
 * Capacity commitments: how many trucks (or shipments) a contract carrier has agreed to supply on a
 * lane and vehicle per day, week or month. Allocated is never stored: it is the carrier's awarded,
 * not-cancelled trips on that lane and vehicle with a pickup date in the period, so it follows awards
 * and cancellations by itself. Commitments are optional: a carrier without one is offered as before.
 */

type Commitment = CapacityCommitment;

const utcDay = (day: string) => new Date(`${day}T00:00:00.000Z`);
const addDays = (day: string, n: number) => new Date(utcDay(day).getTime() + n * DAY_MS).toISOString().slice(0, 10);

/** The period (YYYY-MM-DD, both ends inclusive) that contains `day`. Weeks run Monday to Sunday. */
export function periodWindow(period: CapacityPeriod | string, day: string) {
  if (period === 'DAILY') return { from: day, to: day };
  if (period === 'WEEKLY') {
    const back = (utcDay(day).getUTCDay() + 6) % 7;
    const from = addDays(day, -back);
    return { from, to: addDays(from, 6) };
  }
  const from = `${day.slice(0, 7)}-01`;
  const d = utcDay(from);
  const next = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
}

/** CURRENT, NOT_STARTED or EXPIRED on `day` by the contract dates. */
export function commitmentStatus(c: Pick<Commitment, 'validFrom' | 'validTo'>, day = istToday()) {
  if (isoDate(c.validFrom)! > day) return 'NOT_STARTED' as const;
  if (isoDate(c.validTo)! < day) return 'EXPIRED' as const;
  return 'CURRENT' as const;
}

/** A trip or booking is on this commitment when the cities, truck type and (if set) body type match. */
function onCommitment(
  c: Commitment,
  r: {
    origin: string | null | undefined;
    destination: string | null | undefined;
    truckType: string | null;
    bodyType: string | null;
  },
) {
  return (
    c.truckType === r.truckType &&
    (c.bodyType == null || c.bodyType === r.bodyType) &&
    normCity(c.origin) === normCity(r.origin) &&
    normCity(c.destination) === normCity(r.destination)
  );
}

/**
 * Trips counted against a commitment in a period: awarded to the carrier, not cancelled, same lane and
 * vehicle, pickup date in the period and inside the contract dates.
 */
export async function allocated(db: Db, c: Commitment, from: string, to: string) {
  const lo = [from, isoDate(c.validFrom)!].sort()[1];
  const hi = [to, isoDate(c.validTo)!].sort()[0];
  if (lo > hi) return 0;
  const trips = await db.trip.findMany({
    where: {
      shipperId: c.shipperId,
      carrierId: c.carrierId,
      status: { not: 'CANCELLED' },
      cancelledAt: null,
      truckType: c.truckType,
      ...(c.bodyType ? { bodyType: c.bodyType } : {}),
      pickupDate: { gte: utcDay(lo), lte: utcDay(hi) },
    },
    select: {
      truckType: true,
      bodyType: true,
      pickupAddress: { select: { city: true } },
      dropAddress: { select: { city: true } },
    },
  });
  return trips.filter((t) =>
    onCommitment(c, {
      origin: t.pickupAddress?.city,
      destination: t.dropAddress?.city,
      truckType: t.truckType,
      bodyType: t.bodyType,
    }),
  ).length;
}

/** Committed, allocated and remaining for the period containing `day`. */
export async function tracking(db: Db, c: Commitment, day: string) {
  const { from, to } = periodWindow(c.period, day);
  const used = await allocated(db, c, from, to);
  return { from, to, minQty: c.minQty, committed: c.maxQty, allocated: used, remaining: Math.max(0, c.maxQty - used) };
}

// ---------- master data screen ----------

const include = { carrier: { select: { id: true, name: true } } } as const;
type WithCarrier = Commitment & { carrier: { id: string; name: string } };

async function toView(c: WithCarrier, day?: string) {
  const today = istToday();
  const status = commitmentStatus(c, today);
  // The period shown: the one containing the chosen day (or today), kept inside the contract dates.
  const want = day ?? today;
  const shown = [[want, isoDate(c.validFrom)!].sort()[1], isoDate(c.validTo)!].sort()[0];
  return {
    id: c.id,
    carrierId: c.carrierId,
    carrierName: c.carrier.name,
    origin: c.origin,
    destination: c.destination,
    truckType: c.truckType,
    bodyType: c.bodyType,
    unit: c.unit,
    period: c.period,
    minQty: c.minQty,
    maxQty: c.maxQty,
    validFrom: isoDate(c.validFrom),
    validTo: isoDate(c.validTo),
    allowExtra: c.allowExtra,
    status,
    tracking: await tracking(prisma, c, shown),
  };
}

export type CommitmentView = Awaited<ReturnType<typeof toView>>;

export async function listCommitments(shipperId: string, q: { carrierId?: string; date?: string } = {}) {
  const rows = await prisma.capacityCommitment.findMany({
    where: { shipperId, isActive: true, ...(q.carrierId ? { carrierId: q.carrierId } : {}) },
    include,
    orderBy: [{ carrier: { name: 'asc' } }, { origin: 'asc' }, { destination: 'asc' }, { validFrom: 'asc' }],
  });
  const day = q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : undefined;
  return { commitments: await Promise.all(rows.map((r) => toView(r, day))) };
}

async function ownCommitment(shipperId: string, id: string) {
  const c = await prisma.capacityCommitment.findFirst({ where: { id, shipperId, isActive: true }, include });
  if (!c) throw notFound('That capacity commitment was not found.');
  return c;
}

/** Same carrier, lane, vehicle and period with overlapping contract dates: one would double-count the other. */
async function assertNoOverlap(shipperId: string, d: CommitmentInput, exceptId?: string) {
  const rows = await prisma.capacityCommitment.findMany({
    where: {
      shipperId,
      carrierId: d.carrierId,
      isActive: true,
      truckType: d.truckType,
      bodyType: d.bodyType,
      period: d.period,
      validFrom: { lte: d.validTo },
      validTo: { gte: d.validFrom },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  });
  const clash = rows.find(
    (r) => normCity(r.origin) === normCity(d.origin) && normCity(r.destination) === normCity(d.destination),
  );
  if (clash)
    throw conflict(
      `This carrier already has a ${d.period.toLowerCase()} commitment for this lane and vehicle from ${isoDate(clash.validFrom)} to ${isoDate(clash.validTo)}. Edit that one, or change the dates.`,
      { validFrom: 'Overlaps another commitment for this lane and vehicle.' },
    );
}

const dataOf = (d: CommitmentInput) => ({
  origin: d.origin,
  destination: d.destination,
  truckType: d.truckType,
  bodyType: d.bodyType,
  unit: d.unit,
  period: d.period,
  minQty: d.minQty,
  maxQty: d.maxQty,
  validFrom: d.validFrom,
  validTo: d.validTo,
  allowExtra: d.allowExtra,
});

const auditData = (
  c: {
    carrierId: string;
    origin: string;
    destination: string;
    truckType: string;
    period: string;
    minQty: number;
    maxQty: number;
  },
  carrier: string,
) => ({
  carrierId: c.carrierId,
  carrier,
  lane: `${c.origin} → ${c.destination}`,
  truckType: c.truckType,
  period: c.period,
  minQty: c.minQty,
  maxQty: c.maxQty,
});

export async function createCommitment(shipperId: string, actorId: string, body: Record<string, unknown>) {
  const d = parseCommitment(body);
  const link = await assertListed(shipperId, d.carrierId);
  await assertNoOverlap(shipperId, d);
  const c = await prisma.capacityCommitment.create({
    data: { shipperId, carrierId: link.carrierId, ...dataOf(d) },
    include,
  });
  await audit(actorId, 'CAPACITY_COMMITMENT_CREATED', auditData(c, link.carrier.name));
  return { commitment: await toView(c) };
}

export async function updateCommitment(shipperId: string, actorId: string, id: string, body: Record<string, unknown>) {
  const cur = await ownCommitment(shipperId, id);
  const d = parseCommitment({ ...body, carrierId: cur.carrierId }, cur);
  await assertNoOverlap(shipperId, d, id);
  const c = await prisma.capacityCommitment.update({ where: { id }, data: dataOf(d), include });
  await audit(actorId, 'CAPACITY_COMMITMENT_UPDATED', auditData(c, c.carrier.name));
  return { commitment: await toView(c) };
}

export async function deleteCommitment(shipperId: string, actorId: string, id: string) {
  const c = await ownCommitment(shipperId, id);
  await prisma.capacityCommitment.delete({ where: { id } });
  await audit(actorId, 'CAPACITY_COMMITMENT_DELETED', auditData(c, c.carrier.name));
}

// ---------- booking ----------

/** One limit on a carrier: a lane-and-vehicle commitment, or the shipper's monthly total for the carrier. */
export interface CapacityLimit {
  unit: string;
  period: string;
  from: string;
  to: string;
  committed: number;
  allocated: number;
  remaining: number;
  /** Commitment used up but it allows extra: still offered, marked above commitment. */
  extra: boolean;
  /** Used up and no extra allowed: not offered for a CONTRACT booking. */
  full: boolean;
  /** Monthly total only: offers sent to the carrier this month and not yet accepted; they count once accepted. */
  openOffers?: number;
}

/**
 * A carrier's room for this booking's pickup day. The top-level figures are the limit that runs out
 * first (`source`); `monthly` is the shipper's total for the carrier in the month, `route` the lane and
 * vehicle commitment. The carrier is `full` when either is used up (the monthly total allows no extra).
 */
export interface CarrierCapacity extends CapacityLimit {
  source: 'ROUTE' | 'TOTAL';
  monthly: CapacityLimit | null;
  route: CapacityLimit | null;
}

export interface BookingRoute {
  origin: string;
  destination: string;
  truckType: string;
  bodyType: string | null;
}

/** Shipments given to each carrier by this shipper with a pickup date in the month of `day` (cancelled not counted). */
export async function monthlyAllocated(db: Db, shipperId: string, carrierIds: string[], day: string) {
  const { from, to } = periodWindow('MONTHLY', day);
  const rows = carrierIds.length
    ? await db.trip.groupBy({
        by: ['carrierId'],
        where: {
          shipperId,
          carrierId: { in: carrierIds },
          status: { not: 'CANCELLED' },
          cancelledAt: null,
          pickupDate: { gte: utcDay(from), lte: utcDay(to) },
        },
        _count: { _all: true },
      })
    : [];
  return { from, to, counts: new Map(rows.map((r) => [r.carrierId!, r._count._all])) };
}

/** The shipper's monthly total for each carrier that has one, with what is used and left in the month of `day`. */
export async function monthlyTotals(db: Db, shipperId: string, carrierIds: string[], day: string) {
  const out = new Map<string, CapacityLimit>();
  if (!carrierIds.length) return out;
  const links = await db.shipperCarrier.findMany({
    where: { shipperId, carrierId: { in: carrierIds }, monthlyShipmentLimit: { not: null } },
    select: { carrierId: true, monthlyShipmentLimit: true },
  });
  if (!links.length) return out;
  const { from, to, counts } = await monthlyAllocated(db, shipperId, links.map((l) => l.carrierId), day);
  const open = await db.quote.groupBy({
    by: ['carrierId'],
    where: {
      carrierId: { in: links.map((l) => l.carrierId) },
      status: 'REQUESTED',
      trip: {
        shipperId,
        sourcingMode: 'CONTRACT',
        status: 'QUOTES_REQUESTED',
        cancelledAt: null,
        pickupDate: { gte: utcDay(from), lte: utcDay(to) },
      },
    },
    _count: { _all: true },
  });
  const openBy = new Map(open.map((o) => [o.carrierId, o._count._all]));
  for (const l of links) {
    const committed = l.monthlyShipmentLimit!;
    const allocated = counts.get(l.carrierId) ?? 0;
    const remaining = Math.max(0, committed - allocated);
    out.set(l.carrierId, {
      unit: 'SHIPMENTS',
      period: 'MONTHLY',
      from,
      to,
      committed,
      allocated,
      remaining,
      extra: false,
      full: remaining <= 0,
      openOffers: openBy.get(l.carrierId) ?? 0,
    });
  }
  return out;
}

/**
 * Capacity per carrier for a booking. A carrier missing from the map has no limit that applies on that
 * day (offered as before). Two kinds of limit: the lane-and-vehicle commitments (with several matching,
 * the one with the most room counts; any room left, or one that allows extra, keeps the carrier on
 * offer) and the shipper's monthly total per carrier. Whichever runs out first is the headline.
 */
export async function capacityFor(
  db: Db,
  shipperId: string,
  carrierIds: string[],
  r: BookingRoute,
  day: string,
): Promise<Map<string, CarrierCapacity>> {
  const out = new Map<string, CarrierCapacity>();
  if (!carrierIds.length) return out;
  const routes = new Map<string, CapacityLimit>();
  const rows = await db.capacityCommitment.findMany({
    where: {
      shipperId,
      carrierId: { in: carrierIds },
      isActive: true,
      truckType: r.truckType,
      validFrom: { lte: utcDay(day) },
      validTo: { gte: utcDay(day) },
    },
  });
  for (const c of rows) {
    if (!onCommitment(c, r)) continue;
    const t = await tracking(db, c, day);
    const cap: CapacityLimit = {
      unit: c.unit,
      period: c.period,
      from: t.from,
      to: t.to,
      committed: t.committed,
      allocated: t.allocated,
      remaining: t.remaining,
      extra: t.remaining <= 0 && c.allowExtra,
      full: t.remaining <= 0 && !c.allowExtra,
    };
    const cur = routes.get(c.carrierId);
    const rank = (x: CapacityLimit) => (x.remaining > 0 ? 2 + x.remaining : x.extra ? 1 : 0);
    if (!cur || rank(cap) > rank(cur)) routes.set(c.carrierId, cap);
  }
  const totals = await monthlyTotals(db, shipperId, carrierIds, day);
  for (const id of new Set([...routes.keys(), ...totals.keys()])) {
    const route = routes.get(id) ?? null;
    const monthly = totals.get(id) ?? null;
    // Used up beats room left; otherwise the smaller room (a tie goes to the route commitment).
    const pickMonthly = !!monthly && (!route || monthly.full || (!route.full && monthly.remaining < route.remaining));
    const head = pickMonthly ? monthly! : route!;
    const full = !!(monthly?.full || route?.full);
    out.set(id, { ...head, extra: !full && head.extra, full, source: pickMonthly ? 'TOTAL' : 'ROUTE', monthly, route });
  }
  return out;
}

/** Short line for the booking card and form: "12 of 40 left this month", or the route limit when that is tighter. */
export function capacityLeftText(c: Pick<CarrierCapacity, 'source' | 'remaining' | 'committed' | 'extra' | 'period'> & { monthly?: CapacityLimit | null }) {
  if (c.extra) return 'Over its commitment';
  const where =
    c.source === 'TOTAL'
      ? 'this month'
      : c.period === 'DAILY'
        ? 'that day on this route'
        : c.period === 'WEEKLY'
          ? 'this week on this route'
          : 'this month on this route';
  const note = c.source === 'TOTAL' ? openOffersNote(c.monthly) : '';
  return `${c.remaining} of ${c.committed} left ${where}${note ? ` (${note})` : ''}`;
}

/** "2 offers waiting, counted once accepted" for the monthly total, or '' when none are open. */
export const openOffersNote = (m: { openOffers?: number } | null | undefined) =>
  m?.openOffers ? `${m.openOffers} ${m.openOffers === 1 ? 'offer' : 'offers'} waiting, counted once accepted` : '';

/** Said to the carrier accepting: the load would go past what it committed to this shipper. */
export const CAPACITY_FULL = (c?: Pick<CarrierCapacity, 'source' | 'allocated' | 'committed' | 'period'>) => {
  const per = (p: string) => (p === 'DAILY' ? 'that day' : p === 'WEEKLY' ? 'this week' : 'this month');
  const message = !c
    ? 'Your committed capacity with this shipper is used up for this period, so this load cannot be accepted.'
    : c.source === 'TOTAL'
      ? `You have used your monthly total with this shipper (${c.allocated} of ${c.committed} this month), so this load cannot be accepted.`
      : `You have used your ${c.period.toLowerCase()} commitment for this lane and vehicle (${c.allocated} of ${c.committed} ${per(c.period)}), so this load cannot be accepted.`;
  return new HttpError(409, 'CAPACITY_FULL', message);
};

/**
 * Award check for a CONTRACT acceptance: refuses when the carrier's commitment for this trip's lane,
 * vehicle and pickup day is used up and allows no extra. Run before the trip is awarded.
 */
export async function assertCapacityTx(
  db: Db,
  trip: {
    shipperId: string;
    pickupDate: Date | null;
    truckType: string | null;
    bodyType: string | null;
    pickupAddress: { city: string } | null;
    dropAddress: { city: string } | null;
  },
  carrierId: string,
) {
  // Serialise awards for the same shipper and carrier: without this two parallel accepts both count
  // the same used total and both pass. An advisory lock (not a ShipperCarrier row lock) because that
  // row may not exist (no monthly total) while route commitments still need serialising. It is
  // released with the transaction and always taken after the trip lock, so there is no ordering cycle.
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${trip.shipperId + ':' + carrierId}))`;
  if (!trip.pickupDate || !trip.truckType || !trip.pickupAddress || !trip.dropAddress) return;
  const caps = await capacityFor(
    db,
    trip.shipperId,
    [carrierId],
    {
      origin: trip.pickupAddress.city,
      destination: trip.dropAddress.city,
      truckType: trip.truckType,
      bodyType: trip.bodyType,
    },
    isoDate(trip.pickupDate)!,
  );
  const cap = caps.get(carrierId);
  if (cap?.full) throw CAPACITY_FULL(cap.monthly?.full ? { ...cap.monthly, source: 'TOTAL' } : cap.route?.full ? { ...cap.route, source: 'ROUTE' } : cap);
}

/** Master data > Capacity: each carrier's monthly total with this shipper, with what is used and left in the month of `date` (today by default). */
export async function listMonthlyTotals(shipperId: string, date?: string) {
  const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : istToday();
  const links = await prisma.shipperCarrier.findMany({
    where: { shipperId, monthlyShipmentLimit: { not: null } },
    select: { carrierId: true },
  });
  const totals = await monthlyTotals(prisma, shipperId, links.map((l) => l.carrierId), day);
  return { totals: [...totals.entries()].map(([carrierId, t]) => ({ carrierId, ...t })) };
}
