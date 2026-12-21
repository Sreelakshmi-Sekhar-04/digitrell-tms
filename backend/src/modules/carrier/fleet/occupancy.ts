import { prisma } from '../../../lib/prisma';
import type { Db } from '../../trips/trip.tx';
import { LEAVE_APPROVED } from '../../../constants/carrier.constants';
import { IST_OFFSET_MS } from '../../../constants/time.constants';
import { BUSY, DEFAULT_TRIP_DAYS, OPEN_ENDED } from './fleet.constants';

/**
 * One rule for "is this truck or driver free": a truck or driver is busy for a load if it holds a trip in BUSY whose
 * occupied days overlap the load's days. Days are IST calendar days (as day numbers).
 * A trip occupies pickup day → its end: promised (or expected) arrival day, else pickup + the carrier's quoted transit
 * days, else pickup + DEFAULT_TRIP_DAYS. A trip that is IN_TRANSIT or ON_HOLD has no end until it is delivered.
 * The load being checked occupies its pickup day → pickup + its transit days (default as above).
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
  t: { pickupDate?: Date | null; reportingAt?: Date | null; quotes?: { carrierId: string; transitDays: number | null }[] },
  carrierId?: string,
  pickupOverride?: Date | null,
): Window {
  const start = dayNum(pickupOverride ?? t.pickupDate ?? t.reportingAt ?? new Date());
  const days = t.quotes?.find((q) => q.carrierId === carrierId)?.transitDays ?? DEFAULT_TRIP_DAYS;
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
  /** null = until delivered. */
  end: number | null;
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
    return {
      tripId: t.id,
      number: t.number,
      truckId: t.truckId,
      driverId: t.driverId,
      start: w.start,
      end: open ? null : Math.max(w.start, arrival ? dayNum(arrival) : w.end),
      route: `${t.pickupAddress?.city ?? t.lane?.origin ?? ''} → ${t.dropAddress?.city ?? t.lane?.destination ?? ''}`,
      reportingAt: t.reportingAt,
    };
  });
}

export const overlaps = (s: { start: number; end: number | null }, w: Window) =>
  s.start <= w.end && (s.end == null || s.end >= w.start);

/** "SH-24167 until 21 Dec", or "SH-24167 (on the road)" for a trip not yet delivered. */
export const slotText = (s: Slot) => `${s.number}${s.end == null ? ' (on the road)' : ` until ${dayText(s.end)}`}`;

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
export async function busyDuring(carrierId: string, w: Window, exceptTripId?: string, db: Db = prisma) {
  const slots = (await occupiedSlots({ carrierId }, exceptTripId, db)).filter((s) => overlaps(s, w));
  const truck = new Map<string, string>();
  const driver = new Map<string, string>();
  for (const s of slots) {
    if (s.truckId && !truck.has(s.truckId)) truck.set(s.truckId, slotText(s));
    if (s.driverId && !driver.has(s.driverId)) driver.set(s.driverId, slotText(s));
  }
  return { truck, driver, leave: await leaveDuring(carrierId, w, db) };
}
