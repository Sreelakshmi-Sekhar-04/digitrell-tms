/**
 * One-line review of each carrier from THIS shipper's own trip history with it (never another shipper's data), shown
 * beside the carrier on the booking card. Deterministic: only counts and timestamps that exist; with no data there is no warning.
 */
import { prisma } from '../../lib/prisma';

/** How many of the shipper's latest trips with a carrier are looked at. */
export const REVIEW_TRIPS = 5;
/** Pickup counts as late when the driver reached or loaded later than the reporting time plus this. */
export const PICKUP_GRACE_MS = 2 * 3600_000;
/** Delivery counts as late when it came later than the promised ETA plus this. */
export const DELIVERY_GRACE_MS = 2 * 3600_000;
/** Warn when at least this many of the last REVIEW_PICKUP_WINDOW trips were late for pickup. */
export const WARN_LATE_PICKUPS = 2;
export const REVIEW_PICKUP_WINDOW = 3;
/** Warn when at least this many deliveries among the reviewed trips were late. */
export const WARN_LATE_DELIVERIES = 2;
/** Warn when at least this many of the carrier's last REVIEW_TRIPS offers from this shipper were declined. */
export const WARN_DECLINED_OFFERS = 2;
const PICKUP_EVENTS = ['TRACK_REACHED_PICKUP', 'TRACK_LOADED'];
const OPEN_CLAIM = 'RAISED';

export interface CarrierNote {
  note: string;
  warn: boolean;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

export async function carrierNotes(companyId: string, carrierIds: string[]): Promise<Map<string, CarrierNote>> {
  const out = new Map<string, CarrierNote>();
  if (!carrierIds.length) return out;
  const [trips, offers] = await Promise.all([
    prisma.trip.findMany({
      where: { shipperId: companyId, carrierId: { in: carrierIds }, cancelledAt: null, awardedAt: { not: null } },
      select: { id: true, carrierId: true, reportingAt: true, deliveredAt: true, promisedEta: true, claims: { select: { status: true } } },
      orderBy: { awardedAt: 'desc' },
      take: REVIEW_TRIPS * carrierIds.length * 2,
    }),
    prisma.quote.findMany({
      where: { carrierId: { in: carrierIds }, trip: { shipperId: companyId }, status: { in: ['DECLINED', 'EXPIRED', 'AWARDED', 'QUOTED', 'LOST', 'WITHDRAWN'] } },
      select: { carrierId: true, status: true },
      orderBy: { createdAt: 'desc' },
      take: REVIEW_TRIPS * carrierIds.length * 2,
    }),
  ]);
  const events = trips.length
    ? await prisma.auditLog.findMany({
        where: { tripId: { in: trips.map((t) => t.id) }, action: { in: PICKUP_EVENTS } },
        select: { tripId: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      })
    : [];
  const firstPickup = new Map<string, Date>();
  for (const e of events) if (!firstPickup.has(e.tripId!)) firstPickup.set(e.tripId!, e.createdAt);

  for (const id of carrierIds) {
    const mine = trips.filter((t) => t.carrierId === id).slice(0, REVIEW_TRIPS);
    const myOffers = offers.filter((o) => o.carrierId === id).slice(0, REVIEW_TRIPS);
    // Pickup: only trips that have both a reporting time and a recorded pickup step can be judged.
    const judged = mine.filter((t) => t.reportingAt && firstPickup.has(t.id));
    const window = judged.slice(0, REVIEW_PICKUP_WINDOW);
    const latePickups = window.filter((t) => firstPickup.get(t.id)!.getTime() > t.reportingAt!.getTime() + PICKUP_GRACE_MS).length;
    const delivered = mine.filter((t) => t.deliveredAt && t.promisedEta);
    const lateDeliveries = delivered.filter((t) => t.deliveredAt!.getTime() > t.promisedEta!.getTime() + DELIVERY_GRACE_MS).length;
    const declined = myOffers.filter((o) => o.status === 'DECLINED').length;
    const openClaims = mine.reduce((n, t) => n + t.claims.filter((c) => c.status === OPEN_CLAIM).length, 0);

    const bad: string[] = [];
    let warn = false;
    if (latePickups > 0) {
      bad.push(`Late for pickup on ${latePickups} of the last ${window.length} ${plural(window.length, 'trip', 'trips')}`);
      if (latePickups >= WARN_LATE_PICKUPS) warn = true;
    }
    if (lateDeliveries > 0) {
      bad.push(`late delivery on ${lateDeliveries} of ${delivered.length}`);
      if (lateDeliveries >= WARN_LATE_DELIVERIES) warn = true;
    }
    if (declined > 0) {
      bad.push(`declined ${declined} of your last ${myOffers.length} ${plural(myOffers.length, 'offer', 'offers')}`);
      if (declined >= WARN_DECLINED_OFFERS) warn = true;
    }
    if (openClaims > 0) {
      bad.push(`${openClaims} open ${plural(openClaims, 'claim', 'claims')}`);
      warn = true;
    }
    if (bad.length) {
      const line = bad.join('; ');
      out.set(id, { note: line.charAt(0).toUpperCase() + line.slice(1), warn });
    } else if (judged.length) out.set(id, { note: `On time on the last ${Math.min(judged.length, REVIEW_TRIPS)} ${plural(judged.length, 'trip', 'trips')}`, warn: false });
    else if (!mine.length) out.set(id, { note: 'No trips with you yet', warn: false });
    // Trips exist but none can be judged: no note rather than a guess.
  }
  return out;
}
