import type { Driver, Trip } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { Actor } from '../../types/auth.types';
import {
  eventTimeline,
  markDelivered,
  recordEvent,
  reportProblem,
  trackFlags,
  uploadPod,
  type DeliveredInput,
  type EventInput,
  type PodInput,
} from '../carrier/execution/on-road.service';
import { notifyCarrier } from '../notifications/notification.service';
import { driverStep, driverTripSelect, isDone, toDriverChatView, type DriverChatView } from './driver-chat.mapper';
import { linkEnded, resolveDriverLink } from './driver-link.service';

/**
 * The driver's side of a trip, opened from a link. Every write goes through the carrier's on-road services, so
 * the order of steps, the statuses and the audit rows are the same whoever enters them.
 */

/** The driver as the actor on audit rows; the history shows ids that start "driver:" as "Driver". */
const actorFor = (d: Driver): Actor => ({ id: `driver:${d.id}`, name: d.name, roles: [] });

/** The problems this driver reported (kind and time only), read from the audit rows that carry the driver's id. */
async function reportedProblems(tripId: string, driver: Driver) {
  const rows = await prisma.auditLog.findMany({
    where: { tripId, actor: actorFor(driver).id, action: { in: ['EXCEPTION_REPORTED', 'DELAY_NOTICE'] } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((r) => {
    const kind = r.action === 'DELAY_NOTICE' ? 'DELAY' : String((r.data as { kind?: unknown } | null)?.kind ?? 'OTHER');
    return { type: `PROBLEM_${kind}`, at: r.createdAt, location: null };
  });
}

export async function driverChatView(trip: Pick<Trip, 'id'>, driver: Driver): Promise<DriverChatView> {
  const [t, flags, steps, problems] = await Promise.all([
    prisma.trip.findUniqueOrThrow({ where: { id: trip.id }, select: driverTripSelect }),
    trackFlags([trip.id]),
    eventTimeline(trip.id),
    reportedProblems(trip.id, driver),
  ]);
  const timeline = [...steps, ...problems].sort((a, b) => a.at.getTime() - b.at.getTime());
  return toDriverChatView(t, driver, driverStep(t, flags.get(trip.id)), timeline);
}

/** Once the POD is in, the link only says "done": every other route answers as an ended link. */
export async function assertNotDone(tripId: string): Promise<void> {
  const t = await prisma.trip.findUniqueOrThrow({
    where: { id: tripId },
    select: { status: true, documents: driverTripSelect.documents },
  });
  if (isDone(t)) throw linkEnded();
}

const queues = new Map<string, Promise<unknown>>();
/**
 * Runs one driver update of a trip at a time (per API instance). "Reached" steps are read back from the audit log,
 * which is written after the change commits, so a double tap would otherwise be recorded twice.
 */
async function inTurn<T>(tripId: string, run: () => Promise<T>): Promise<T> {
  const turn = (queues.get(tripId) ?? Promise.resolve()).then(run, run);
  queues.set(tripId, turn);
  try {
    return await turn;
  } finally {
    if (queues.get(tripId) === turn) queues.delete(tripId);
  }
}

/** One driver update, then the fresh view. The link is checked again: it may have ended during a slow upload. */
const update = (
  token: string,
  tripId: string,
  write: (carrierId: string, by: Actor, tripNumber: string) => Promise<unknown>,
) =>
  inTurn(tripId, async () => {
    const { trip, driver } = await resolveDriverLink(token);
    if (!trip.carrierId) throw linkEnded();
    await write(trip.carrierId, actorFor(driver), trip.number);
    return driverChatView(trip, driver);
  });

export const driverEvent = (token: string, tripId: string, d: EventInput) =>
  update(token, tripId, (carrierId, by) => recordEvent(tripId, carrierId, by, d));

export const driverDelivered = (token: string, tripId: string, d: DeliveredInput) =>
  update(token, tripId, (carrierId, by) => markDelivered(tripId, carrierId, by, d));

type ProblemInput = Parameters<typeof reportProblem>[3];
const PROBLEM_TITLE: Record<ProblemInput['kind'], string> = {
  BREAKDOWN: 'Breakdown',
  ACCIDENT: 'Accident',
  DELAY: 'Delay',
  OTHER: 'Problem',
};

/**
 * A problem from the road. Once it is saved, the carrier's bell rings: nobody there entered it, so nobody knows yet.
 * After the save, only notifyCarrier runs, and it never throws: an alert must not fail a saved report.
 */
export const driverProblem = (token: string, tripId: string, d: ProblemInput) =>
  update(token, tripId, async (carrierId, by, tripNumber) => {
    await reportProblem(tripId, carrierId, by, d);
    await notifyCarrier(carrierId, {
      kind: 'DRIVER_PROBLEM',
      tripId,
      title: `${PROBLEM_TITLE[d.kind]} reported on ${tripNumber}`,
      body: `${by.name}: ${d.description}`,
    });
  });

/** No LR number is sent, so the photo never matches on its own: the shipper reviews and accepts it. */
export const driverPod = (token: string, tripId: string, d: Pick<PodInput, 'photo' | 'remarks'>) =>
  update(token, tripId, (carrierId, by) =>
    uploadPod(tripId, carrierId, by, { lrNumber: '', photoUrl: null, remarks: d.remarks, photo: d.photo }),
  );
