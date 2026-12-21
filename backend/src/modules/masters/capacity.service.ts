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

/** A carrier's room on this booking's lane and vehicle for the pickup day. */
export interface CarrierCapacity {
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
}

export interface BookingRoute {
  origin: string;
  destination: string;
  truckType: string;
  bodyType: string | null;
}

/**
 * Capacity per carrier for a booking. A carrier missing from the map has no commitment valid on that
 * day for this lane and vehicle (offered as before). With several matching commitments the one with
 * the most room counts; any room left, or one that allows extra, keeps the carrier on offer.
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
    const cap: CarrierCapacity = {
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
    const cur = out.get(c.carrierId);
    const rank = (x: CarrierCapacity) => (x.remaining > 0 ? 2 + x.remaining : x.extra ? 1 : 0);
    if (!cur || rank(cap) > rank(cur)) out.set(c.carrierId, cap);
  }
  return out;
}

/** Said to the carrier accepting: the load would go past what it committed to this shipper. */
export const CAPACITY_FULL = () =>
  new HttpError(
    409,
    'CAPACITY_FULL',
    'Your committed capacity with this shipper for this lane and vehicle is used up for this period, so this load cannot be accepted.',
  );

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
  if (caps.get(carrierId)?.full) throw CAPACITY_FULL();
}
