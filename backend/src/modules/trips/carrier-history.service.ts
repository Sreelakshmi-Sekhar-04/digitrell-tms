import { DAY_MS } from '../../constants/time.constants';
import type { Db } from './trip.tx';
import {
  HISTORY_DAYS,
  HISTORY_MAX_OFFERS,
  HISTORY_MAX_TRIPS,
  HISTORY_WINDOW_DAYS,
  HISTORY_RECENT,
  HISTORY_RECENT_OFFERS,
  LATE_PICKUP_GRACE_MIN,
  MAX_WARNINGS,
  SLOW_POD_DAYS,
  WARN_BREAKDOWNS,
  WARN_CLAIMS,
  WARN_LATE_DELIVERY,
  WARN_LATE_PICKUP,
  WARN_OFFERS_MISSED,
  WARN_SLOW_POD,
  WARNING_ORDER,
  type WarningCode,
} from './carrier-history.constants';

/*
 * What the shipper should know about a carrier before booking: short, factual warnings worked out from
 * this shipper's own trips with that carrier. Nothing is stored; it follows the trips and offers, and
 * never reads another shipper's data. Shipper-only: never returned by a carrier endpoint.
 */

export interface CarrierWarning {
  code: WarningCode;
  text: string;
}

export interface CarrierHistory {
  /** Shipments this shipper has given the carrier (cancelled not counted). 0 = new carrier. */
  shipments: number;
  warnings: CarrierWarning[];
  /** Deliveries with this shipper in the last 180 days that had an ETA, and how many arrived by it. */
  onTime: { delivered: number; onTime: number; pct: number | null };
  /** Ready to show: "80% on time (4 of 5)", or "No history with you yet". */
  onTimeText: string;
}

export const NO_HISTORY_TEXT = 'No history with you yet';
export const onTimeText = (delivered: number, onTime: number) =>
  delivered ? `${Math.round((100 * onTime) / delivered)}% on time (${onTime} of ${delivered})` : NO_HISTORY_TEXT;

const MIN_MS = 60_000;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const latest = <T>(rows: T[], at: (r: T) => number, n: number) => [...rows].sort((a, b) => at(b) - at(a)).slice(0, n);

export async function carrierHistory(
  db: Db,
  shipperId: string,
  carrierIds: string[],
  now: Date = new Date(),
): Promise<Map<string, CarrierHistory>> {
  const out = new Map<string, CarrierHistory>();
  if (!carrierIds.length) return out;

  // Only the last 180 days are read (warnings look at the last 5 shipments, 6 offers and 90 days),
  // newest first, so the queries stay small however long the shipper has traded with the carrier.
  const since = new Date(now.getTime() - HISTORY_WINDOW_DAYS * DAY_MS);
  const roadSince = new Date(now.getTime() - HISTORY_DAYS * DAY_MS);
  const trips = await db.trip.findMany({
    where: {
      shipperId,
      carrierId: { in: carrierIds },
      status: { not: 'CANCELLED' },
      cancelledAt: null,
      OR: [{ awardedAt: { gte: since } }, { deliveredAt: { gte: since } }, { reportingAt: { gte: since } }],
    },
    select: { id: true, carrierId: true, reportingAt: true, promisedEta: true, deliveredAt: true },
    orderBy: { createdAt: 'desc' },
    take: HISTORY_MAX_TRIPS,
  });
  const tripIds = trips.map((t) => t.id);

  const [reached, pods, exceptions, claims, offers] = await Promise.all([
    db.auditLog.findMany({
      where: { tripId: { in: tripIds }, action: 'TRACK_REACHED_PICKUP', createdAt: { gte: since } },
      select: { tripId: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
    db.document.findMany({
      where: { tripId: { in: tripIds }, kind: 'POD', isVoid: false },
      select: { tripId: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    }),
    db.tripException.findMany({
      where: { tripId: { in: tripIds }, kind: { in: ['BREAKDOWN', 'DELAY'] }, createdAt: { gte: roadSince } },
      select: { tripId: true },
    }),
    db.claim.findMany({
      where: { tripId: { in: tripIds }, status: { not: 'WITHDRAWN' }, createdAt: { gte: roadSince } },
      select: { tripId: true, kind: true },
    }),
    db.quote.findMany({
      where: {
        carrierId: { in: carrierIds },
        trip: { shipperId },
        status: { in: ['AWARDED', 'DECLINED', 'EXPIRED'] },
        createdAt: { gte: since },
      },
      select: { carrierId: true, status: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_MAX_OFFERS,
    }),
  ]);

  const first = (rows: { tripId: string | null; createdAt: Date }[]) => {
    const m = new Map<string, Date>();
    for (const r of rows) if (r.tripId && !m.has(r.tripId)) m.set(r.tripId, r.createdAt);
    return m;
  };
  const reachedAt = first(reached);
  const podAt = first(pods);
  const carrierOf = new Map(trips.map((t) => [t.id, t.carrierId!]));

  for (const carrierId of carrierIds) {
    const mine = trips.filter((t) => t.carrierId === carrierId);
    const found = new Map<WarningCode, string>();

    // Late to pickup: reached the pickup after the reporting time plus the grace.
    const pickups = latest(
      mine.filter((t) => t.reportingAt && reachedAt.has(t.id)),
      (t) => reachedAt.get(t.id)!.getTime(),
      HISTORY_RECENT,
    );
    const latePickups = pickups.filter(
      (t) => reachedAt.get(t.id)!.getTime() > t.reportingAt!.getTime() + LATE_PICKUP_GRACE_MIN * MIN_MS,
    ).length;
    if (latePickups >= WARN_LATE_PICKUP)
      found.set('LATE_PICKUP', `Late to pickup on ${latePickups} of the last ${pickups.length} shipments`);

    // Late delivery: delivered after the ETA promised at loading.
    const delivered = latest(
      mine.filter((t) => t.deliveredAt && t.promisedEta),
      (t) => t.deliveredAt!.getTime(),
      HISTORY_RECENT,
    );
    const lateDeliveries = delivered.filter((t) => t.deliveredAt! > t.promisedEta!).length;
    if (lateDeliveries >= WARN_LATE_DELIVERY)
      found.set('LATE_DELIVERY', `Delivered late on ${lateDeliveries} of the last ${delivered.length} shipments`);

    // Slow POD: received more than SLOW_POD_DAYS after delivery, or still missing after that long.
    const podLimit = SLOW_POD_DAYS * DAY_MS;
    const podWaited = latest(
      mine.filter((t) => t.deliveredAt && (podAt.has(t.id) || now.getTime() - t.deliveredAt.getTime() > podLimit)),
      (t) => t.deliveredAt!.getTime(),
      HISTORY_RECENT,
    );
    const slowPods = podWaited.filter(
      (t) => (podAt.get(t.id)?.getTime() ?? now.getTime()) - t.deliveredAt!.getTime() > podLimit,
    ).length;
    if (slowPods >= WARN_SLOW_POD)
      found.set('SLOW_POD', `POD came more than ${SLOW_POD_DAYS} days late on ${slowPods} of the last ${podWaited.length} shipments`);

    // Offers passed on or left to expire.
    const asked = latest(
      offers.filter((o) => o.carrierId === carrierId),
      (o) => o.createdAt.getTime(),
      HISTORY_RECENT_OFFERS,
    );
    const declined = asked.filter((o) => o.status === 'DECLINED').length;
    const expired = asked.filter((o) => o.status === 'EXPIRED').length;
    if (declined + expired >= WARN_OFFERS_MISSED) {
      const what =
        declined && expired
          ? `Declined ${declined} and let ${expired} expire`
          : declined
            ? `Declined ${declined}`
            : `Let ${expired}`;
      found.set('OFFERS_MISSED', `${what} of the last ${asked.length} offers${declined ? '' : ' expire'}`);
    }

    // Breakdowns, delays and claims in the last HISTORY_DAYS days.
    const ids = new Set(mine.map((t) => t.id));
    const roadTrouble = exceptions.filter((e) => ids.has(e.tripId)).length;
    if (roadTrouble >= WARN_BREAKDOWNS)
      found.set('BREAKDOWNS', `${roadTrouble} breakdowns or delays on the road in the last ${HISTORY_DAYS} days`);
    const myClaims = claims.filter((c) => carrierOf.get(c.tripId) === carrierId);
    if (myClaims.length >= WARN_CLAIMS) {
      const kinds = new Set(myClaims.map((c) => c.kind));
      const word = kinds.size === 1 ? `${[...kinds][0]!.toLowerCase()} claim` : 'claim';
      found.set('CLAIMS', `${plural(myClaims.length, word, `${word}s`)} in the last ${HISTORY_DAYS} days`);
    }

    // On-time rate: every delivery in the window with a promised ETA, delivered by that ETA.
    const measured = mine.filter((t) => t.deliveredAt && t.promisedEta && t.deliveredAt >= since);
    const byEta = measured.filter((t) => t.deliveredAt! <= t.promisedEta!).length;

    out.set(carrierId, {
      shipments: mine.length,
      onTime: {
        delivered: measured.length,
        onTime: byEta,
        pct: measured.length ? Math.round((100 * byEta) / measured.length) : null,
      },
      onTimeText: onTimeText(measured.length, byEta),
      warnings: WARNING_ORDER.filter((c) => found.has(c))
        .slice(0, MAX_WARNINGS)
        .map((code) => ({ code, text: found.get(code)! })),
    });
  }
  return out;
}
