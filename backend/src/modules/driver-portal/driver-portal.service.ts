import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, notFound } from '../../errors/http-error';
import type { Actor } from '../../types/auth.types';
import {
  DRIVER_ACTIVE_STATUSES,
  DRIVER_EXCEPTION_REASONS,
  type DriverExceptionReason,
  type DriverStep,
} from '../../constants/portal.constants';
import { loadTrip, type TripFull } from '../tender/tender.service';
import { inTxValue } from '../trips/trip.tx';
import { reportExceptionTx, type Proposal } from '../trips/exception.service';
import { markDelivered, recordEvent, uploadPod } from '../carrier/execution/on-road.service';
import { annotateEvent, foldEventNotes } from '../carrier/execution/event-extras.service';
import { driverAddExpense, listExpenses, readReceipt, type ExpenseInput } from '../carrier/execution/expense.service';
import { podSummary, type PodPageFile } from '../documents/pod-page.service';
import { notifyCarrier, notifyShipper } from '../notifications/notification.service';
import { listTripFiles, saveTripFile, type readTripFile } from '../documents/trip-file.service';
import { driverHomeView, driverTripRow, driverTripView, type StepFlags } from './driver-portal.mapper';

/**
 * Driver portal (`/api/driver`). A driver sees and works only the trips they are the current driver of.
 * Every step goes through the same carrier services as the carrier desk (carrier/execution/on-road.service.ts),
 * so the status flow, audit events and what the shipper sees stay exactly the same.
 */

export interface DriverCtx {
  driverId: string;
  carrierId: string;
  actor: Actor;
}

const conflict = (code: string, message: string) => new HttpError(409, code, message);

/** The trip, only if this driver is its current driver at this carrier. Anything else is a plain 404. */
async function myTrip(tripId: string, ctx: DriverCtx): Promise<TripFull> {
  const trip = await loadTrip(tripId).catch(() => null);
  if (!trip || trip.driverId !== ctx.driverId || trip.carrierId !== ctx.carrierId)
    throw notFound('That trip is not assigned to you.');
  return trip;
}

const FLAG_ACTIONS: Record<string, keyof StepFlags> = {
  DRIVER_ACKNOWLEDGED: 'acknowledged',
  TRACK_REACHED_PICKUP: 'arrivedPickup',
  DRIVER_LOADING_STARTED: 'loadingStarted',
  DRIVER_LOADING_COMPLETED: 'loadingCompleted',
  TRACK_LOADED: 'departed',
  TRACK_REACHED_DROP: 'arrivedDrop',
  DELIVERED: 'delivered',
};

/** When each step was first recorded (audit log; there is no separate event table). */
export async function stepFlags(tripIds: string[]): Promise<Map<string, StepFlags>> {
  const rows = tripIds.length
    ? await prisma.auditLog.findMany({
        where: { tripId: { in: tripIds }, action: { in: Object.keys(FLAG_ACTIONS) } },
        select: { tripId: true, action: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      })
    : [];
  const out = new Map<string, StepFlags>();
  for (const id of tripIds) out.set(id, {});
  for (const r of rows) {
    const f = out.get(r.tripId!)!;
    const k = FLAG_ACTIONS[r.action];
    if (!f[k]) f[k] = r.createdAt;
  }
  return out;
}

/** Home: the trip on the road now, the ones coming up, and what needs doing. */
export async function driverHome(ctx: DriverCtx) {
  const trips = await prisma.trip.findMany({
    where: {
      driverId: ctx.driverId,
      carrierId: ctx.carrierId,
      status: { in: [...DRIVER_ACTIVE_STATUSES, 'DELIVERED'] },
    },
    include: { pickupAddress: true, dropAddress: true, documents: true },
    orderBy: [{ reportingAt: 'asc' }, { pickupDate: 'asc' }],
  });
  const flags = await stepFlags(trips.map((t) => t.id));
  const driver = await prisma.driver.findUnique({ where: { id: ctx.driverId }, select: { name: true } });
  return driverHomeView(driver?.name ?? ctx.actor.name, trips, flags);
}

/** My trips (current) or history (finished, cancelled, or given to another driver). */
export async function driverTrips(ctx: DriverCtx, tab: 'current' | 'history') {
  if (tab === 'current') {
    const trips = await prisma.trip.findMany({
      where: {
        driverId: ctx.driverId,
        carrierId: ctx.carrierId,
        status: { in: [...DRIVER_ACTIVE_STATUSES, 'DELIVERED'] },
      },
      include: { pickupAddress: true, dropAddress: true, documents: true },
      orderBy: [{ reportingAt: 'asc' }, { pickupDate: 'asc' }],
    });
    const flags = await stepFlags(trips.map((t) => t.id));
    return trips.map((t) => driverTripRow(t, flags.get(t.id)!, true));
  }
  const rows = await prisma.driverAssignment.findMany({
    where: { driverId: ctx.driverId, trip: { carrierId: ctx.carrierId } },
    include: { trip: { include: { pickupAddress: true, dropAddress: true, documents: true } } },
    orderBy: { assignedAt: 'desc' },
    take: 100,
  });
  const seen = new Set<string>();
  const out = [];
  for (const r of rows) {
    if (seen.has(r.tripId)) continue;
    seen.add(r.tripId);
    const mine = r.trip.driverId === ctx.driverId;
    const active =
      (DRIVER_ACTIVE_STATUSES as readonly string[]).includes(r.trip.status) || r.trip.status === 'DELIVERED';
    if (mine && active) continue; // still on My trips
    out.push({
      ...driverTripRow(r.trip, {}, mine),
      handedOver: !mine,
      assignedAt: r.assignedAt,
      endedAt: r.endedAt,
      endReason: mine ? null : r.endReason,
    });
  }
  return out;
}

export async function driverTripDetail(tripId: string, ctx: DriverCtx) {
  const trip = await myTrip(tripId, ctx);
  const [flags, consignee, timeline, files, pod, exp] = await Promise.all([
    stepFlags([trip.id]),
    trip.consigneeId ? prisma.consignee.findUnique({ where: { id: trip.consigneeId } }) : null,
    prisma.auditLog
      .findMany({
        where: {
          tripId: trip.id,
          action: {
            in: [
              ...Object.keys(FLAG_ACTIONS),
              'TRACK_LOCATION',
              'POD_RECEIVED',
              'DRIVER_ISSUE_REPORTED',
              'EXCEPTION_RESOLVED',
              'EVENT_NOTE',
            ],
          },
        },
        orderBy: { createdAt: 'asc' },
      })
      .then(foldEventNotes),
    listTripFiles(trip.id, ['DRIVER_ISSUE', 'EVENT']),
    podSummary(trip.id),
    listExpenses(trip.id, { driverId: ctx.driverId }),
  ]);
  const truck = trip.truckId ? await prisma.truck.findUnique({ where: { id: trip.truckId } }) : null;
  return driverTripView(trip, flags.get(trip.id)!, consignee, truck, timeline, files, ctx.actor.id, pod, exp);
}

async function openAssignment(tripId: string, ctx: DriverCtx, truckNumber: string | null) {
  const open = await prisma.driverAssignment.findFirst({ where: { tripId, driverId: ctx.driverId, endedAt: null } });
  return (
    open ??
    prisma.driverAssignment.create({ data: { tripId, driverId: ctx.driverId, truckNumber, assignedById: 'system' } })
  );
}

export type StepInput = {
  step: DriverStep;
  location: string | null;
  eta: Date | null;
  delivered: { goodQty: number; damagedQty: number; remarks: string | null } | null;
  /** Optional note and photo on the step. */
  remarks?: string | null;
  photo?: NonNullable<ReturnType<typeof readTripFile>>;
};

/** One step of the trip, checked for order. Steps that change the trip use the carrier's own services. */
export async function recordDriverStep(tripId: string, ctx: DriverCtx, d: StepInput) {
  const trip = await myTrip(tripId, ctx);
  const f = (await stepFlags([trip.id])).get(trip.id)!;
  const by = ctx.actor;
  const notDispatched = ['TRUCK_CONFIRMED', 'CLEARED'].includes(trip.status);
  switch (d.step) {
    case 'ACKNOWLEDGE': {
      if (!(DRIVER_ACTIVE_STATUSES as readonly string[]).includes(trip.status))
        throw conflict('WRONG_STATE', 'This trip can no longer be acknowledged.');
      if (f.acknowledged) throw conflict('ALREADY_RECORDED', 'You have already acknowledged this trip.');
      const a = await openAssignment(trip.id, ctx, trip.truckNumber);
      await prisma.driverAssignment.update({ where: { id: a.id }, data: { acknowledgedAt: new Date() } });
      await audit(by.id, 'DRIVER_ACKNOWLEDGED', { driver: by.name }, { tripId: trip.id });
      await annotateEvent(trip.id, ctx.carrierId, by.id, 'DRIVER_ACKNOWLEDGED', 'ACKNOWLEDGE', d.location, d);
      break;
    }
    case 'ARRIVED_PICKUP':
      if (notDispatched)
        throw conflict('NOT_DISPATCHED', 'Your office has not issued the LR yet. Wait for it before going to pickup.');
      await recordEvent(trip.id, ctx.carrierId, by, {
        type: 'REACHED_PICKUP',
        location: d.location,
        eta: null,
        remarks: d.remarks,
        photo: d.photo,
      });
      break;
    case 'LOADING_STARTED':
      if (trip.status !== 'READY_FOR_PICKUP') throw conflict('WRONG_STATE', 'Loading can be recorded only at pickup.');
      if (!f.arrivedPickup) throw conflict('OUT_OF_ORDER', 'Mark “Arrived at pickup” first.');
      if (f.loadingStarted) throw conflict('ALREADY_RECORDED', 'Loading start is already recorded.');
      await audit(by.id, 'DRIVER_LOADING_STARTED', { location: d.location }, { tripId: trip.id });
      await annotateEvent(trip.id, ctx.carrierId, by.id, 'DRIVER_LOADING_STARTED', 'LOADING_STARTED', null, d);
      break;
    case 'LOADING_COMPLETED':
      if (trip.status !== 'READY_FOR_PICKUP') throw conflict('WRONG_STATE', 'Loading can be recorded only at pickup.');
      if (!f.loadingStarted) throw conflict('OUT_OF_ORDER', 'Mark “Loading started” first.');
      if (f.loadingCompleted) throw conflict('ALREADY_RECORDED', 'Loading is already marked complete.');
      await audit(by.id, 'DRIVER_LOADING_COMPLETED', { location: d.location }, { tripId: trip.id });
      await annotateEvent(trip.id, ctx.carrierId, by.id, 'DRIVER_LOADING_COMPLETED', 'LOADING_COMPLETED', null, d);
      break;
    case 'DEPARTED':
      if (trip.status === 'READY_FOR_PICKUP' && !f.loadingCompleted)
        throw conflict('OUT_OF_ORDER', 'Mark “Loading completed” before you leave.');
      await recordEvent(trip.id, ctx.carrierId, by, {
        type: 'LOADED',
        location: d.location,
        eta: d.eta,
        remarks: d.remarks,
        photo: d.photo,
      });
      break;
    case 'LOCATION':
      await recordEvent(trip.id, ctx.carrierId, by, {
        type: 'LOCATION',
        location: d.location,
        eta: d.eta,
        remarks: d.remarks,
        photo: d.photo,
      });
      break;
    case 'ARRIVED_DROP':
      await recordEvent(trip.id, ctx.carrierId, by, {
        type: 'REACHED_DROP',
        location: d.location,
        eta: null,
        remarks: d.remarks,
        photo: d.photo,
      });
      break;
    case 'DELIVERED':
      await markDelivered(trip.id, ctx.carrierId, by, {
        ...d.delivered!,
        remarks: d.delivered!.remarks ?? d.remarks ?? null,
        photo: d.photo,
      });
      break;
  }
  return driverTripDetail(trip.id, ctx);
}

/** The signed POD, one or more pages. Uploading never approves it: a shipper user verifies, or rejects with a reason. */
export async function driverPod(tripId: string, ctx: DriverCtx, remarks: string | null, pages: PodPageFile[]) {
  const trip = await myTrip(tripId, ctx);
  const lr = trip.documents.find((x) => x.kind === 'LR' && !x.isVoid);
  await uploadPod(trip.id, ctx.carrierId, ctx.actor, { lrNumber: lr?.number ?? '', photoUrl: null, remarks, pages });
  await notifyShipper(trip.shipperId, {
    kind: 'POD_UPLOADED',
    tripId: trip.id,
    title: `POD uploaded for ${trip.number}`,
    body: `By driver ${ctx.actor.name}. Waiting for your verification.`,
  });
  return driverTripDetail(trip.id, ctx);
}

/** The driver's expenses on this trip (their own only). */
export async function driverExpenses(tripId: string, ctx: DriverCtx) {
  const trip = await myTrip(tripId, ctx);
  return listExpenses(trip.id, { driverId: ctx.driverId });
}

/** A new expense from the driver: SUBMITTED, waits for the carrier to approve. */
export async function submitDriverExpense(
  tripId: string,
  ctx: DriverCtx,
  d: ExpenseInput,
  file: Express.Multer.File | undefined,
) {
  const trip = await myTrip(tripId, ctx);
  await driverAddExpense(trip, ctx.actor, d, readReceipt(file));
  return listExpenses(trip.id, { driverId: ctx.driverId });
}

/**
 * A problem on the road. On a trip in transit it is the shared exception (a delay is a notice; anything else puts
 * the trip on hold for the carrier to fix, exactly as when the carrier desk reports it). Before departure or while
 * already on hold it is recorded as a notice. Either way the carrier and shipper are told at once.
 */
export async function reportDriverIssue(
  tripId: string,
  ctx: DriverCtx,
  d: { reason: DriverExceptionReason; description: string; location: string | null; newEta: Date | null },
  photo: NonNullable<ReturnType<typeof readTripFile>> | undefined,
) {
  const trip = await myTrip(tripId, ctx);
  const meta = DRIVER_EXCEPTION_REASONS[d.reason];
  const description = `${meta.label}: ${d.description}`;
  let exceptionId: string;
  if (trip.status === 'IN_TRANSIT') {
    const proposal: Proposal | null =
      meta.kind === 'DELAY' && d.newEta
        ? { fix: 'WAIT', label: meta.label, newEta: d.newEta.toISOString(), extraCost: 0, payer: 'CARRIER' }
        : null;
    ({ exceptionId } = await inTxValue((db) =>
      reportExceptionTx(db, trip.id, meta.kind, description, proposal, ctx.actor.id),
    ));
  } else if ((DRIVER_ACTIVE_STATUSES as readonly string[]).includes(trip.status)) {
    const ex = await prisma.tripException.create({
      data: {
        tripId: trip.id,
        kind: meta.kind,
        description,
        status: 'NOTICE',
        resolvedAt: new Date(),
        proposal: Prisma.JsonNull,
      },
    });
    exceptionId = ex.id;
  } else {
    throw conflict('WRONG_STATE', 'Problems can be reported only on a trip you are running.');
  }
  await prisma.tripException.update({
    where: { id: exceptionId },
    data: { source: 'DRIVER', reason: d.reason, location: d.location, reportedById: ctx.actor.id },
  });
  if (photo) await saveTripFile(trip.id, ctx.carrierId, ctx.actor.id, 'DRIVER_ISSUE', exceptionId, photo);
  await audit(
    ctx.actor.id,
    'DRIVER_ISSUE_REPORTED',
    {
      reason: d.reason,
      label: meta.label,
      description: d.description,
      location: d.location,
      exceptionId,
      photo: !!photo,
    },
    { tripId: trip.id },
  );
  const n = {
    kind: 'DRIVER_ISSUE',
    tripId: trip.id,
    title: `${ctx.actor.name} reported: ${meta.label} on ${trip.number}`,
    body: d.description,
  };
  await notifyCarrier(trip.carrierId, n);
  await notifyShipper(trip.shipperId, n).catch(() => undefined);
  return driverTripDetail(trip.id, ctx);
}

/** The driver's own record (read-only here; the carrier keeps it). */
export async function driverProfile(ctx: DriverCtx) {
  const d = await prisma.driver.findUnique({ where: { id: ctx.driverId } });
  const carrier = await prisma.company.findUnique({
    where: { id: ctx.carrierId },
    select: { name: true, phone: true },
  });
  if (!d) throw notFound('Your driver record no longer exists.');
  return {
    name: d.name,
    phone: d.phone,
    email: d.email,
    language: d.language,
    licenceNumber: d.licenceNumber,
    licenceClass: d.licenceClass,
    licenceExpiry: d.licenceExpiry,
    carrier: { name: carrier?.name ?? null, phone: carrier?.phone ?? null },
  };
}
