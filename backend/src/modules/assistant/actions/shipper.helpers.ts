import { HttpError } from '../../../errors/http-error';
import { inr } from '../../../utils/format.utils';
import { loadTrip, type TripFull } from '../../tender/tender.service';
import { dryRun, type Db } from '../../trips/trip.tx';
import type { ShipperActor } from '../../trips/trip.types';
import type { ActionResult, SummaryLine, ToolContext } from '../assistant.types';
import { tripIdByNumber } from '../tools/tool.helpers';

export { inr };

/** The signed-in user as the trip, billing and exception services expect (role and approval limit rules read it). */
export const actorOf = (ctx: ToolContext): ShipperActor => ({
  id: ctx.user.id,
  name: ctx.user.name,
  role: ctx.user.role,
});

/** The trip argument every shipper tool takes: the number the user sees in the app. */
export const TRIP_PROP = {
  type: 'string',
  description: 'Shipment number as shown in the app, e.g. SH-1042',
};

/** The company's trip for the number the user gave (404 for any other company), noted so the chat can link it. */
export async function tripFor(ctx: ToolContext, raw: unknown): Promise<TripFull> {
  const trip = await loadTrip(await tripIdByNumber(ctx.companyId, raw), ctx.companyId);
  ctx.trips?.set(trip.number, trip.id);
  return trip;
}

/** Same trip again at confirm time, from the id stored in the payload. Always scoped to the company. */
export const tripOfPayload = (ctx: ToolContext, payload: Record<string, unknown>, db?: Db) =>
  loadTrip(String(payload.tripId), ctx.companyId, db);

export const routeOf = (t: TripFull) =>
  `${t.pickupAddress?.city ?? t.lane?.origin ?? '?'} → ${t.dropAddress?.city ?? t.lane?.destination ?? '?'}`;

/** The first lines of every card: which trip, where it goes, and who carries it. */
export function tripLines(t: TripFull): SummaryLine[] {
  const lines: SummaryLine[] = [{ label: 'Shipment', value: `${t.number} · ${routeOf(t)}` }];
  if (t.carrier) lines.push({ label: 'Carrier', value: t.carrier.name });
  return lines;
}

/** What a confirmed action tells the chat, with a link to the trip. */
export const tripResult = (t: { id: string; number: string }, message: string): ActionResult => ({
  message,
  href: `/shipments/${t.id}`,
  tripId: t.id,
  tripNumber: t.number,
});

/** The payload every trip action stores: which trip, by id (never shown to the model) and number. */
export const tripPayload = (t: TripFull) => ({ tripId: t.id, tripNumber: t.number });

/**
 * Runs the service's own state change inside a transaction that is rolled back, and returns what it
 * produced. A refusal (role, approval limit, wrong stage) throws the service's HttpError, so the card is
 * never offered for something confirm would refuse. Not for steps that draw a sequence number.
 */
export async function trial<T>(run: (db: Db) => Promise<T>): Promise<T> {
  let out!: T;
  await dryRun(async (db) => {
    out = await run(db);
  });
  return out;
}

/**
 * stale() for a card: the snapshot shown at prepare time is recomputed now and compared. A service
 * refusal is not "stale": confirm runs the service again and reports its own message.
 */
export function staleWhen(
  snapshot: (ctx: ToolContext, payload: Record<string, unknown>, db?: Db) => Promise<string>,
): (ctx: ToolContext, payload: Record<string, unknown>, shown?: string, db?: Db) => Promise<boolean> {
  return async (ctx, payload, shown, db) => {
    try {
      return (await snapshot(ctx, payload, db)) !== (shown ?? '');
    } catch (e) {
      if (e instanceof HttpError) return false;
      throw e;
    }
  };
}

/** Plain optional text argument: trimmed, empty becomes undefined. */
export const text = (v: unknown): string | undefined => {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  return s || undefined;
};

/** Only the named keys the model actually gave (so a service that edits "fields present" sees just those). */
export function given(args: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (args[k] !== undefined && args[k] !== null) out[k] = args[k];
  return out;
}
