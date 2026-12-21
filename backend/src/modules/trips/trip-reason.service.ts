import { markInsightsStale } from '../../lib/insight-records';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { badRequest, forbidden, notFound } from '../../errors/http-error';
import { REASON_ETA_SLIP_MS, REASON_LABELS, REASON_NOTE_MAX, type ReasonSide } from '../../constants/trip-reason.constants';
import { notifyCarrier, notifyShipper } from '../notifications/notification.service';
import type { After, Db } from './trip.tx';

/**
 * Two-way reasons on a trip: why it is late or changed, from the carrier or the shipper. Append-only; the trip keeps
 * a pointer to each side's latest. Only the trip's shipper and its CURRENT carrier can read or write, so a carrier
 * that was replaced loses sight of the trip and its old reasons stop showing.
 */

export interface ReasonInput {
  category: string;
  note?: string | null;
  eta?: Date | null;
}

/** Who writes: the user and the company they act for. */
export interface ReasonActor {
  id: string;
  name: string;
  companyId: string;
}

export interface ReasonView {
  /** Id of the TripReason or TripException row. */
  id: string;
  source: 'REASON' | 'PROBLEM';
  side: ReasonSide;
  category: string;
  label: string;
  note: string | null;
  eta: string | null;
  createdAt: string;
  /** One line ready to show: "Breakdown · Clutch failure" or "Breakdown: Clutch failure" for a reported problem. */
  text: string;
}

const PROBLEM_KIND: Record<string, string> = { BREAKDOWN: 'Breakdown', ACCIDENT: 'Accident', DELAY: 'Delay', OTHER: 'Other' };

const line = (label: string, note: string | null) => (note ? `${label} · ${note}` : label);

/** Checks category and note for a side; returns the cleaned note. */
export function validateReason(side: ReasonSide, input: ReasonInput): string | null {
  const labels = REASON_LABELS[side];
  if (!Object.prototype.hasOwnProperty.call(labels, input.category))
    throw badRequest('Pick a reason from the list.', { category: 'Pick a reason from the list.' });
  const note = input.note?.trim() ? input.note.trim() : null;
  if (note && note.length > REASON_NOTE_MAX)
    throw badRequest(`Keep the note under ${REASON_NOTE_MAX} characters.`, { note: `Keep the note under ${REASON_NOTE_MAX} characters.` });
  if (input.category === 'OTHER' && !note)
    throw badRequest('Add a short note when the reason is Other.', { note: 'Add a short note when the reason is Other.' });
  if (input.eta && Number.isNaN(input.eta.getTime())) throw badRequest('The new ETA is not a valid date.', { eta: 'Not a valid date.' });
  return note;
}

/**
 * True when a carrier's new ETA needs a reason: it is later than the promised ETA, or at least 30 minutes later
 * than the previous ETA. The carrier location update calls this and answers 422 REASON_REQUIRED.
 */
export function reasonRequired(trip: { promisedEta: Date | null; eta: Date | null }, newEta: Date): boolean {
  if (trip.promisedEta && newEta.getTime() > trip.promisedEta.getTime()) return true;
  return !!trip.eta && newEta.getTime() >= trip.eta.getTime() + REASON_ETA_SLIP_MS;
}

/**
 * Records one reason inside the caller's transaction (the row, the trip pointer and the audit row commit together).
 * The returned `after` tells the other side; run it once the transaction has committed.
 */
export async function recordReasonTx(
  db: Db,
  trip: { id: string },
  side: ReasonSide,
  actor: ReasonActor,
  input: ReasonInput,
): Promise<{ reason: ReasonView; after: After }> {
  const note = validateReason(side, input);
  // Re-read the trip: the carrier may have changed since the caller loaded it.
  const t = await db.trip.findUnique({ where: { id: trip.id }, select: { id: true, number: true, shipperId: true, carrierId: true } });
  if (!t) throw notFound('That shipment no longer exists.');
  const allowed = side === 'SHIPPER' ? actor.companyId === t.shipperId : !!t.carrierId && actor.companyId === t.carrierId;
  if (!allowed) throw forbidden('You cannot add a reason to this shipment.');

  const row = await db.tripReason.create({
    data: { tripId: t.id, side, category: input.category, note, eta: input.eta ?? null, createdById: actor.id },
  });
  await db.trip.update({
    where: { id: t.id },
    data: side === 'SHIPPER' ? { shipperReasonId: row.id } : { carrierReasonId: row.id },
  });
  await audit(
    actor.name,
    'TRIP_REASON_ADDED',
    { by: actor.id, side, category: input.category, eta: input.eta?.toISOString() ?? null },
    { tripId: t.id, reason: note ?? undefined },
    db,
  );
  const label = REASON_LABELS[side][input.category]!;
  const after: After = async () => {
    markInsightsStale(t.shipperId, t.carrierId);
    const n = {
      kind: 'TRIP_REASON',
      tripId: t.id,
      title: `${t.number}: ${side === 'CARRIER' ? 'carrier' : 'shipper'} gave a reason`,
      body: line(label, note),
    };
    if (side === 'CARRIER') await notifyShipper(t.shipperId, n);
    else await notifyCarrier(t.carrierId, n);
  };
  return { reason: toView(row), after };
}

function toView(r: {
  id: string;
  side: string;
  category: string;
  note: string | null;
  eta: Date | null;
  createdAt: Date;
}): ReasonView {
  const side = r.side as ReasonSide;
  const label = REASON_LABELS[side][r.category] ?? r.category;
  return {
    id: r.id,
    source: 'REASON',
    side,
    category: r.category,
    label,
    note: r.note,
    eta: r.eta?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    text: line(label, r.note),
  };
}

function problemView(e: { id: string; kind: string; description: string; proposal: unknown; createdAt: Date }): ReasonView {
  const label = PROBLEM_KIND[e.kind] ?? e.kind;
  const newEta = (e.proposal as { newEta?: string } | null)?.newEta;
  return {
    id: e.id,
    source: 'PROBLEM',
    side: 'CARRIER',
    category: e.kind,
    label,
    note: e.description,
    eta: newEta && !Number.isNaN(new Date(newEta).getTime()) ? new Date(newEta).toISOString() : null,
    createdAt: e.createdAt.toISOString(),
    text: `${label}: ${e.description}`,
  };
}

export interface LatestReasons {
  /** The carrier's latest word: the newer of its latest reason and its latest open reported problem. */
  carrier: ReasonView | null;
  shipper: ReasonView | null;
}

/**
 * Latest reasons per trip. A carrier entry counts only when written by a user of the trip's CURRENT carrier.
 * Callers must already have scoped `tripIds` to trips the viewer may see.
 */
export async function latestReasons(tripIds: string[]): Promise<Map<string, LatestReasons>> {
  const out = new Map<string, LatestReasons>(tripIds.map((id) => [id, { carrier: null, shipper: null }]));
  if (!tripIds.length) return out;
  const trips = await prisma.trip.findMany({
    where: { id: { in: tripIds } },
    select: { id: true, carrierId: true, carrierReasonId: true, shipperReasonId: true },
  });
  const ids = trips.flatMap((t) => [t.carrierReasonId, t.shipperReasonId]).filter((x): x is string => !!x);
  const [rows, problems] = await Promise.all([
    prisma.tripReason.findMany({ where: { id: { in: ids } } }),
    prisma.tripException.findMany({
      // NOTICE = a plain delay the carrier reported (closed at once, no approval): still the carrier's reason.
      where: { tripId: { in: tripIds }, status: { in: ['OPEN', 'AWAITING_SHIPPER', 'NOTICE'] } },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  const writers = await prisma.user.findMany({
    where: { id: { in: rows.filter((r) => r.side === 'CARRIER').map((r) => r.createdById) } },
    select: { id: true, companyId: true },
  });
  const companyOf = new Map(writers.map((u) => [u.id, u.companyId]));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const t of trips) {
    const cur = out.get(t.id)!;
    const c = t.carrierReasonId ? byId.get(t.carrierReasonId) : undefined;
    const carrierRow = c && t.carrierId && companyOf.get(c.createdById) === t.carrierId ? toView(c) : null;
    const p = problems.find((e) => e.tripId === t.id && !!t.carrierId);
    const problem = p ? problemView(p) : null;
    cur.carrier =
      carrierRow && problem
        ? new Date(carrierRow.createdAt) >= new Date(problem.createdAt)
          ? carrierRow
          : problem
        : (carrierRow ?? problem);
    const s = t.shipperReasonId ? byId.get(t.shipperReasonId) : undefined;
    cur.shipper = s ? toView(s) : null;
  }
  return out;
}

/** History of both sides (reasons and reported problems), newest first, for a trip the viewer's company is part of. Earlier carriers' entries are hidden. */
export async function listReasons(tripId: string, viewerCompanyId: string): Promise<ReasonView[]> {
  const trip = await prisma.trip.findUnique({ where: { id: tripId }, select: { shipperId: true, carrierId: true } });
  if (!trip || (viewerCompanyId !== trip.shipperId && viewerCompanyId !== trip.carrierId)) throw notFound('That shipment no longer exists.');
  const rows = await prisma.tripReason.findMany({ where: { tripId }, orderBy: { createdAt: 'desc' }, take: 100 });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.filter((r) => r.side === 'CARRIER').map((r) => r.createdById))] } },
    select: { id: true, companyId: true },
  });
  const companyOf = new Map(users.map((u) => [u.id, u.companyId]));
  // Problems the carrier reported (Report a problem) are its reasons too, so both lists read as one history.
  const problems = trip.carrierId
    ? await prisma.tripException.findMany({ where: { tripId }, orderBy: { createdAt: 'desc' }, take: 50 })
    : [];
  return [
    ...rows
      .filter((r) => r.side === 'SHIPPER' || (!!trip.carrierId && companyOf.get(r.createdById) === trip.carrierId))
      .map(toView),
    ...problems.map(problemView),
  ].sort((x, y) => y.createdAt.localeCompare(x.createdAt));
}
