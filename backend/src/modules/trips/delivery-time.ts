import { prisma } from '../../lib/prisma';
import { IST_OFFSET_MS, DAY_MS } from '../../constants/time.constants';
import { DEFAULT_TRIP_DAYS } from '../carrier/fleet/fleet.constants';
import { dayNum } from '../carrier/fleet/occupancy';
import { offerCandidates } from '../tender/tender.service';
import type { Validator } from '../../validation/validator';
import type { Db } from './trip.tx';

/**
 * The expected delivery time: set by the shipper at booking (Trip.promisedEta), the date on-time is measured against.
 * No carrier or driver step writes it; their arrival times go to Trip.eta.
 */
export const DELIVERY_HOUR = '18:00';
export const MAX_DELIVERY_DAYS = 30;
const PAST_TRIPS = 10;

/** India calendar day of a moment, YYYY-MM-DD. */
const istDay = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
/** "YYYY-MM-DDTHH:mm" (India time), the form every input uses. */
export const deliveryText = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 16);
const atIst = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`);

/** `days` after the day of `base`, at DELIVERY_HOUR; a day later when that would not be after `base`. */
export function deliveryAfter(base: Date, days: number): Date {
  let at = atIst(istDay(new Date(base.getTime() + Math.max(0, days) * DAY_MS)), DELIVERY_HOUR);
  while (at.getTime() <= base.getTime()) at = new Date(at.getTime() + DAY_MS);
  return at;
}

export interface SuggestFor {
  shipperId: string;
  /** Reporting time of the pickup (or the best known moment of it). */
  base: Date;
  origin: string;
  destination: string;
  truckType: string | null;
  /** From the contract line or quote the load goes on, when known. */
  transitDays?: number | null;
}

/** The one suggestion rule: base + transit days (contract line or quote, else past trips on the route, else the default). */
export async function suggestDeliveryAt(q: SuggestFor, db: Db = prisma): Promise<Date> {
  let days = q.transitDays ?? null;
  if (days == null && q.truckType)
    days = (await offerCandidates(q.shipperId, q.origin, q.destination, q.truckType, istDay(q.base))).find((c) => c.transitDays != null)?.transitDays ?? null;
  if (days == null) days = await pastTransitDays(q, db);
  return deliveryAfter(q.base, days ?? DEFAULT_TRIP_DAYS);
}

/** The middle of this shipper's last delivered trips on the route, in days; null with none. */
async function pastTransitDays(q: SuggestFor, db: Db): Promise<number | null> {
  const rows = await db.trip.findMany({
    where: { shipperId: q.shipperId, deliveredAt: { not: null }, pickupDate: { not: null }, pickupAddress: { city: q.origin }, dropAddress: { city: q.destination } },
    orderBy: { deliveredAt: 'desc' },
    take: PAST_TRIPS,
    select: { pickupDate: true, deliveredAt: true },
  });
  const days = rows
    .map((t) => Math.round((Date.parse(istDay(t.deliveredAt!)) - Date.parse(istDay(t.pickupDate!))) / DAY_MS))
    .filter((n) => n >= 0 && n <= MAX_DELIVERY_DAYS)
    .sort((a, b) => a - b);
  return days.length ? days[Math.floor(days.length / 2)]! : null;
}

/** The last day (IST day number, as occupancy counts them) a load picked up on `pickupDay` holds a carrier's truck and driver. */
export type EndOn = (pickupDay: string, carrierId: string) => number;
const pickupNum = (day: string) => Date.parse(day) / DAY_MS;

export interface Holds {
  /** What a booking made now would hold: to the shipper's delivery day, else to the suggestion. */
  end: EndOn;
  /** To the suggestion, whatever the shipper typed: tells whether the typed date, or the weight, is what stops a load. */
  usual: EndOn;
}

/**
 * The days a booking holds a truck: pickup day to the expected delivery day, the same window assignment checks. The
 * suggestion moves with the pickup day. `perCarrier` (Contract): each carrier's own transit days, else one for all.
 */
export async function holdDays(
  q: { shipperId: string; day: string; reportingAt: Date | null; origin: string; destination: string; truckType: string; given: Date | null },
  lines: { carrierId: string; transitDays: number | null }[],
  perCarrier: boolean,
): Promise<Holds> {
  const base = q.reportingAt ?? atIst(q.day, '09:00');
  const span = (at: Date) => dayNum(at) - dayNum(base);
  const shared = perCarrier ? null : lines.find((l) => l.transitDays != null)?.transitDays;
  const fallback = span(await suggestDeliveryAt({ ...q, base, transitDays: shared }));
  const own = new Map(perCarrier ? lines.map((l) => [l.carrierId, l.transitDays]) : []);
  const usual: EndOn = (day, carrierId) => {
    const transit = own.get(carrierId);
    return pickupNum(day) + (transit == null ? fallback : span(deliveryAfter(base, transit)));
  };
  const given = q.given ? dayNum(q.given) : null;
  return { usual, end: given == null ? usual : () => given };
}

/** Why a delivery time cannot be used for a pickup at `pickupAt`, or null. */
export function deliveryProblem(at: Date, pickupAt: Date): string | null {
  if (at.getTime() <= pickupAt.getTime()) return 'Expected delivery must be after the pickup time.';
  if (at.getTime() - pickupAt.getTime() > MAX_DELIVERY_DAYS * DAY_MS)
    return `Expected delivery can be at most ${MAX_DELIVERY_DAYS} days after pickup.`;
  return null;
}

/** Reads "YYYY-MM-DDTHH:mm" (or a date alone, taken as DELIVERY_HOUR), India time; null when blank or not a time. */
export function parseDeliveryAt(v: Validator, raw: string | null): Date | null {
  if (!raw) return null;
  const text = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T${DELIVERY_HOUR}` : raw.replace(' ', 'T');
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text) ? new Date(`${text}:00+05:30`) : null;
  if (!at || Number.isNaN(at.getTime())) {
    v.fail('expectedDeliveryAt', 'Choose the date and time the goods should be delivered.');
    return null;
  }
  return at;
}
