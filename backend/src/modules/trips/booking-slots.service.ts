import { prisma } from '../../lib/prisma';
import { DAY_MS, IST_OFFSET_MS } from '../../constants/time.constants';
import { HttpError } from '../../errors/http-error';

/**
 * Pickup slots: 1-hour windows inside the pickup address's working hours (the address's own "hours" text), from
 * at least LEAD_HOURS from now. When the address has a slot capacity (trucks per slot, set in Masters), a slot
 * with that many shipments already reporting there is full. Nothing is invented: without working hours the whole
 * day is offered and the answer says the hours are not set; without a capacity no slot is ever full.
 */

/** A truck needs this much notice: the first slot offered starts at least this far ahead. */
export const LEAD_HOURS = 2;
/** How far ahead a pickup may be booked (the booking form's own limit). */
export const MAX_DAYS_AHEAD = 60;
/** How many later days are searched for a free slot when the chosen day has none. */
const ALTERNATIVE_DAYS = 7;
const SLOT_MIN = 60;

export interface Slot {
  /** "09:00", India time. */
  time: string;
  /** Shipments already reporting at this pickup in this hour (not cancelled). */
  booked: number;
  available: boolean;
  /** Why it cannot be chosen: FULL (capacity reached). */
  reason?: 'FULL';
}

/** Minutes from midnight of "9", "9:30", "9am", "6 pm", "18:00". Null when not a time. */
function minutesOf(raw: string): number | null {
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\s*$/i.exec(raw);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

/**
 * Opening and closing minutes of an address's working hours: "08:00–20:00", "9am-6pm", "24 h", "24x7". Null when
 * the text is empty or not one of these (then the caller offers the whole day and says so).
 */
export function parseHours(hours: string | null | undefined): { open: number; close: number } | null {
  const t = (hours ?? '').trim().toLowerCase();
  if (!t) return null;
  if (/^(24 ?h(ours|rs)?|24 ?x ?7|24\/7|open 24 ?h(ours)?|round the clock|all day)$/.test(t)) return { open: 0, close: 24 * 60 };
  const parts = t.split(/\s*(?:-|–|—|to)\s*/);
  if (parts.length !== 2) return null;
  // "9-6" without am/pm: a close before the open is in the afternoon.
  const open = minutesOf(parts[0]!);
  let close = minutesOf(parts[1]!);
  if (open === null || close === null) return null;
  if (close <= open && !/am|pm/.test(parts[1]!) && close + 12 * 60 > open) close += 12 * 60;
  if (close <= open) return null;
  return { open, close };
}

/** Today in India as YYYY-MM-DD (offset days later). */
export const istDay = (offset = 0) => new Date(Date.now() + IST_OFFSET_MS + offset * DAY_MS).toISOString().slice(0, 10);
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
/** The UTC instant of an India date and minute of day. */
const instant = (day: string, min: number) => new Date(`${day}T${hhmm(min)}:00+05:30`);

/** The slot a reporting time falls in, as its start: 09:40 is in the 09:00 slot. */
export function slotStart(reportingAt: Date): Date {
  const local = new Date(reportingAt.getTime() + IST_OFFSET_MS);
  local.setUTCMinutes(0, 0, 0);
  return new Date(local.getTime() - IST_OFFSET_MS);
}

/** Shipments reporting at this pickup in the hour that starts at `start` (cancelled ones do not count). */
export async function bookedIn(pickupAddressId: string, start: Date): Promise<number> {
  return prisma.trip.count({
    where: {
      pickupAddressId,
      status: { not: 'CANCELLED' },
      reportingAt: { gte: start, lt: new Date(start.getTime() + SLOT_MIN * 60_000) },
    },
  });
}

/** The slots of one day at one pickup address, with the bookings already in each. */
async function daySlots(address: { id: string; hours: string | null; slotCapacity: number | null }, day: string) {
  const hours = parseHours(address.hours) ?? { open: 0, close: 24 * 60 };
  const earliest = Date.now() + LEAD_HOURS * 3_600_000;
  const starts: number[] = [];
  for (let m = Math.ceil(hours.open / SLOT_MIN) * SLOT_MIN; m + SLOT_MIN <= hours.close; m += SLOT_MIN)
    if (instant(day, m).getTime() >= earliest) starts.push(m);
  if (!starts.length) return [];
  const from = instant(day, starts[0]!);
  const to = instant(day, starts[starts.length - 1]! + SLOT_MIN);
  const trips = await prisma.trip.findMany({
    where: { pickupAddressId: address.id, status: { not: 'CANCELLED' }, reportingAt: { gte: from, lt: to } },
    select: { reportingAt: true },
  });
  const count = new Map<string, number>();
  for (const t of trips) {
    const key = new Date(slotStart(t.reportingAt!).getTime() + IST_OFFSET_MS).toISOString().slice(11, 16);
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  return starts.map((m): Slot => {
    const time = hhmm(m);
    const booked = count.get(time) ?? 0;
    const full = address.slotCapacity != null && booked >= address.slotCapacity;
    return { time, booked, available: !full, ...(full ? { reason: 'FULL' as const } : {}) };
  });
}

/**
 * The pickup slots of a day at one of the company's own pickup addresses, and when none is free, the next days that
 * have one (with their first free time).
 */
export async function pickupSlots(companyId: string, pickupAddressId: string, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))
    throw new HttpError(400, 'VALIDATION', 'Choose a pickup date.', { date: 'Choose a pickup date.' });
  if (date < istDay(0) || date > istDay(MAX_DAYS_AHEAD))
    throw new HttpError(400, 'VALIDATION', `Choose a date from today up to ${MAX_DAYS_AHEAD} days ahead.`, {
      date: `Choose a date from today up to ${MAX_DAYS_AHEAD} days ahead.`,
    });
  // Tenant check: only the company's own, active pickup addresses.
  const address = await prisma.address.findFirst({
    where: { id: pickupAddressId, companyId, isActive: true, kind: { not: 'DROP' } },
    select: { id: true, name: true, hours: true, slotCapacity: true },
  });
  if (!address) throw new HttpError(404, 'NOT_FOUND', 'Choose one of your saved pickup addresses.');
  const slots = await daySlots(address, date);
  const alternatives: { date: string; time: string }[] = [];
  if (!slots.some((s) => s.available)) {
    for (let i = 1; i <= ALTERNATIVE_DAYS && alternatives.length < 3; i++) {
      const day = new Date(Date.parse(date) + i * DAY_MS).toISOString().slice(0, 10);
      if (day > istDay(MAX_DAYS_AHEAD)) break;
      const free = (await daySlots(address, day)).find((s) => s.available);
      if (free) alternatives.push({ date: day, time: free.time });
    }
  }
  return {
    date,
    address: address.name,
    hours: address.hours,
    hoursKnown: parseHours(address.hours) !== null,
    capacity: address.slotCapacity,
    slots,
    alternatives,
  };
}
export type PickupSlots = Awaited<ReturnType<typeof pickupSlots>>;
