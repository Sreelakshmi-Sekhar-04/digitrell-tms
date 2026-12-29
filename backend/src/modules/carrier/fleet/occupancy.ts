import { prisma } from '../../../lib/prisma';
import type { Db } from '../../trips/trip.tx';
import { LEAVE_APPROVED } from '../../../constants/carrier.constants';
import { IST_OFFSET_MS } from '../../../constants/time.constants';
import { BUSY, DEFAULT_TRIP_DAYS, OPEN_ENDED } from './fleet.constants';

/**
 * One rule for "is this truck or driver free": a truck or driver is busy for a load if it holds a trip in BUSY whose
 * occupied days overlap the load's days. Days are IST calendar days (as day numbers).
 * A trip occupies pickup day → its end: the shipper's expected delivery day (else the reported arrival day), else pickup + the carrier's quoted transit
 * days, else pickup + DEFAULT_TRIP_DAYS. A trip that is IN_TRANSIT or ON_HOLD and not delivered by that day is late: it
 * holds its truck and driver through TODAY only (never "until delivered"), so later days are free to offer. "Today"
 * moves, so if it is still on the road then, it is busy then.
 * Assignment is stricter (busyDuring strict): a truck or driver on an undelivered IN_TRANSIT / ON_HOLD trip cannot take
 * another load on any date, until it is delivered. The grid, booking check and driver calendar keep the rule above.
 * The load being checked occupies its pickup day → its expected delivery day (else transit days, default as above).
 */
const DAY = 86_400_000;
export const dayNum = (d: Date) => Math.floor((d.getTime() + IST_OFFSET_MS) / DAY);
export const dayText = (n: number) => new Date(n * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export interface Window {
  start: number;
  end: number;
}

/** The days a load needs a truck: its pickup day (today if unknown) and its transit days (default if unknown). */
export function loadWindow(
  t: { pickupDate?: Date | null; reportingAt?: Date | null; promisedEta?: Date | null; quotes?: { carrierId: string; transitDays: number | null }[] },
  carrierId?: string,
  pickupOverride?: Date | null,
): Window {
  const start = dayNum(pickupOverride ?? t.pickupDate ?? t.reportingAt ?? new Date());
  const own = t.pickupDate ?? t.reportingAt;
  const days =
    t.promisedEta && own
      ? dayNum(t.promisedEta) - dayNum(own)
      : (t.quotes?.find((q) => q.carrierId === carrierId)?.transitDays ?? DEFAULT_TRIP_DAYS);
  return { start, end: start + Math.max(0, days) };
}

/** A trip already under way needs the truck from today until its expected arrival (default days if none). */
export function remainingWindow(t: { promisedEta?: Date | null; eta?: Date | null }): Window {
  const start = dayNum(new Date());
  const arrival = t.promisedEta ?? t.eta;
  return { start, end: Math.max(start, arrival ? dayNum(arrival) : start + DEFAULT_TRIP_DAYS) };
}

export const today = (): Window => {
  const d = dayNum(new Date());
  return { start: d, end: d };
};

export interface Slot {
  tripId: string;
  number: string;
  truckId: string | null;
  driverId: string | null;
  start: number;
  /** Last occupied day. A late on-road trip ends today. */
  end: number;
  /** On the road (IN_TRANSIT / ON_HOLD) and past its due day, so held through today only. */
  late: boolean;
  /** On the road (IN_TRANSIT / ON_HOLD), not delivered yet, late or not. */
  onRoad: boolean;
  /** "Chennai → Bengaluru" and when the truck is due at the plant (IST ISO), for the availability page. */
  route: string;
  reportingAt: Date | null;
}

/** The days each unfinished trip holds its truck and driver. */
export async function occupiedSlots(
  where: Record<string, unknown>,
  exceptTripId?: string,
  db: Db = prisma,
): Promise<Slot[]> {
  const trips = await db.trip.findMany({
    where: { ...where, ...(exceptTripId ? { id: { not: exceptTripId } } : {}), status: { in: [...BUSY] } },
    select: {
      id: true,
      number: true,
      status: true,
      carrierId: true,
      truckId: true,
      driverId: true,
      pickupDate: true,
      reportingAt: true,
      promisedEta: true,
      eta: true,
      pickupAddress: { select: { city: true } },
      dropAddress: { select: { city: true } },
      lane: { select: { origin: true, destination: true } },
      quotes: { select: { carrierId: true, transitDays: true } },
    },
  });
  return trips.map((t) => {
    const w = loadWindow(t, t.carrierId ?? undefined);
    const arrival = t.promisedEta ?? t.eta;
    const open = (OPEN_ENDED as readonly string[]).includes(t.status);
    const dueDay = Math.max(w.start, arrival ? dayNum(arrival) : w.end);
    const todayNum = dayNum(new Date());
    const late = open && dueDay < todayNum;
    return {
      tripId: t.id,
      number: t.number,
      truckId: t.truckId,
      driverId: t.driverId,
      start: w.start,
      end: late ? todayNum : dueDay,
      late,
      onRoad: open,
      route: `${t.pickupAddress?.city ?? t.lane?.origin ?? ''} → ${t.dropAddress?.city ?? t.lane?.destination ?? ''}`,
      reportingAt: t.reportingAt,
    };
  });
}

export const overlaps = (s: { start: number; end: number }, w: Window) => s.start <= w.end && s.end >= w.start;

/** "SH-24167 until 21 Dec", or "SH-24167 (late, on the road) until today" for an on-road trip past its due day. */
export const slotText = (s: Slot, strict = false) =>
  strict && s.onRoad ? `${s.number} (${s.late ? 'late, on the road' : 'on the road'})` : `${s.number}${s.late ? ' (late, on the road) until today' : ` until ${dayText(s.end)}`}`;

/** Drivers on leave during the window, as id → "20–24 Dec" (cancelled leave never counts). */
export async function leaveDuring(carrierId: string, w: Window, db: Db = prisma) {
  const rows = await db.driverLeave.findMany({
    where: { carrierId, cancelledAt: null, status: LEAVE_APPROVED, fromDate: { lte: new Date(w.end * DAY) }, toDate: { gte: new Date(w.start * DAY) } },
    orderBy: { fromDate: 'asc' },
  });
  const out = new Map<string, { from: number; to: number; text: string }>();
  for (const l of rows) {
    if (out.has(l.driverId)) continue;
    const from = dayNum(l.fromDate);
    const to = dayNum(l.toDate);
    out.set(l.driverId, { from, to, text: from === to ? dayText(from) : `${dayText(from)}–${dayText(to)}` });
  }
  return out;
}

/** Trucks and drivers of a carrier that are busy during the window, as id → "SH-x until 21 Dec"; plus drivers on leave. */
export async function busyDuring(
  carrierId: string,
  w: Window,
  exceptTripId?: string,
  db: Db = prisma,
  /** Assignment only: a truck or driver on an undelivered IN_TRANSIT / ON_HOLD trip is busy on every day. */
  opts: { strict?: boolean } = {},
) {
  const strict = !!opts.strict;
  const slots = (await occupiedSlots({ carrierId }, exceptTripId, db)).filter((s) => (strict && s.onRoad) || overlaps(s, w));
  const truck = new Map<string, string>();
  const driver = new Map<string, string>();
  for (const s of slots) {
    if (s.truckId && !truck.has(s.truckId)) truck.set(s.truckId, slotText(s, strict));
    if (s.driverId && !driver.has(s.driverId)) driver.set(s.driverId, slotText(s, strict));
  }
  return { truck, driver, leave: await leaveDuring(carrierId, w, db) };
}
