import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

/** What a chat message says about its shipment, for the "by shipment" view. */
export interface MessageTripView {
  number: string;
  route: string | null;
  status: string;
}

/** A company sees a trip as its shipper or as its carrier; nothing else. */
const seenBy = (companyId: string) => ({ OR: [{ shipperId: companyId }, { carrierId: companyId }] });

/** One batched lookup of the trips this company can see; ids it cannot see are simply absent. */
export async function tripLabels(companyId: string, ids: (string | null | undefined)[]): Promise<Map<string, MessageTripView>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map();
  const rows = await prisma.trip.findMany({
    where: { id: { in: unique }, ...seenBy(companyId) },
    select: {
      id: true,
      number: true,
      status: true,
      pickupAddress: { select: { city: true } },
      dropAddress: { select: { city: true } },
      lane: { select: { origin: true, destination: true } },
    },
  });
  return new Map(
    rows.map((t) => {
      const from = t.pickupAddress?.city ?? t.lane?.origin;
      const to = t.dropAddress?.city ?? t.lane?.destination;
      return [t.id, { number: t.number, route: from && to ? `${from} → ${to}` : null, status: t.status }];
    }),
  );
}

/** The trip id only if this company can see that trip (so a message is never tagged with someone else's shipment). */
export async function visibleTripId(companyId: string, id: unknown, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<string | null> {
  if (typeof id !== 'string' || !id) return null;
  const t = await db.trip.findFirst({ where: { id, ...seenBy(companyId) }, select: { id: true } });
  return t?.id ?? null;
}

/** The turn's trip: the single trip it resolved, else none (several trips = a general message). */
export const singleTripId = (trips: Map<string, string>): string | null => (trips.size === 1 ? [...trips.values()][0] : null);

/** tripId + trip fields for a message or reply; empty when there is no visible trip. */
export async function tripFields(companyId: string, tripId: string | null) {
  const trip = tripId ? (await tripLabels(companyId, [tripId])).get(tripId) : undefined;
  return trip ? { tripId, trip } : { tripId: null };
}
