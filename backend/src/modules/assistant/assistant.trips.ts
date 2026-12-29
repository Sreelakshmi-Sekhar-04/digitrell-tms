import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { summary } from '../carrier/loads/load.mapper';
import { loadExtras, myTrips, syncOpen } from '../carrier/loads/load.service';

/** Stored in AssistantMessage.toolName (unused on user and assistant rows): the message belongs to the General chat. */
export const GENERAL_CHAT_MARK = 'chat:general';

/** What a chat message says about its shipment, for the "by shipment" view. */
export interface MessageTripView {
  number: string;
  route: string | null;
  status: string;
}

/** A carrier sees the loads it won and those offered to it (queued offers stay invisible), as on the load APIs. */
const carrierSees = (companyId: string): Prisma.TripWhereInput => ({
  OR: [{ carrierId: companyId }, { quotes: { some: { carrierId: companyId, offeredAt: { not: null } } } }],
});

/** A company sees a trip as its shipper or as its carrier; nothing else. */
const seenBy = (companyId: string): Prisma.TripWhereInput => ({ OR: [{ shipperId: companyId }, carrierSees(companyId)] });

/**
 * The shipment whose chat a message was typed in: null for none, and the trip APIs' own not-found answer when
 * this company may not see it (or it does not exist).
 */
export async function chatTrip(companyId: string, companyType: 'SHIPPER' | 'CARRIER', id: string | null) {
  if (!id) return null;
  const carrier = companyType === 'CARRIER';
  const trip = await prisma.trip.findFirst({
    where: { id, ...(carrier ? carrierSees(companyId) : { shipperId: companyId }) },
    select: { id: true, number: true },
  });
  if (!trip) throw notFound(carrier ? 'That shipment no longer exists, or it was not sent to you.' : 'That shipment no longer exists.');
  return trip;
}
export type ChatTrip = NonNullable<Awaited<ReturnType<typeof chatTrip>>>;

/** The model's context line for a message typed in a shipment's chat (the number only: the server made it). */
export const chatTripPrompt = (number: string) =>
  `The user is typing in the chat of shipment ${number}. "it", "this" and "the load" mean ${number} unless they name another shipment. If you look up or prepare something for a different shipment, say its number clearly.`;

/**
 * A carrier that was offered a load and has not won it never gets the trip's own status (it would say what another
 * carrier is doing with it): it gets the state the load APIs give ("Not selected", "You passed"...).
 */
async function offeredStates(carrierId: string, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  await syncOpen();
  const trips = await myTrips(carrierId, { id: { in: ids } });
  const extras = await loadExtras(ids);
  return new Map(trips.map((t) => [t.id, summary(t, carrierId, extras).label]));
}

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
      shipperId: true,
      carrierId: true,
      pickupAddress: { select: { city: true } },
      dropAddress: { select: { city: true } },
      lane: { select: { origin: true, destination: true } },
    },
  });
  const offered = await offeredStates(companyId, rows.filter((t) => t.shipperId !== companyId && t.carrierId !== companyId).map((t) => t.id));
  return new Map(
    rows.map((t) => {
      const own = t.shipperId === companyId || t.carrierId === companyId;
      const from = t.pickupAddress?.city ?? t.lane?.origin;
      const to = t.dropAddress?.city ?? t.lane?.destination;
      return [t.id, { number: t.number, route: from && to ? `${from} → ${to}` : null, status: own ? t.status : (offered.get(t.id) ?? 'Closed to you') }];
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
