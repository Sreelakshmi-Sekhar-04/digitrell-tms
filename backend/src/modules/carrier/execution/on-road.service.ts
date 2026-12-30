import { prisma } from '../../../lib/prisma';
import { checkDeliveryCode, claimDeliveryTry } from '../../trips/delivery-code.service';
import { checkQuantities, savePhotos, type Photo } from '../../trips/delivery.service';
import { HttpError, badRequest, forbidden, notFound } from '../../../errors/http-error';
import { formatTruckNumber } from '../../../utils/carrier.utils';
import { loadTrip } from '../../tender/tender.service';
import { storage } from '../../../lib/storage';
import { STORED_POD_PHOTO } from '../../documents/pod-photo.service';
import { claimResponseTx, deliveredTx, podReceivedTx, trackingEventTx } from '../../billing/billing.service';
import { type TRACKING_EVENTS } from '../../../constants/trip.constants';
import {
  proposeFixTx,
  reportExceptionTx,
  resolveExceptionTx,
  type EXCEPTION_KINDS,
  type Proposal,
} from '../../trips/exception.service';
import { reasonRequired, recordReasonTx } from '../../trips/trip-reason.service';
import type { Actor } from '../../../types/auth.types';
import { fixAllowance } from './settlement.service';
import { auditWith, inTx, inTxValue, type After, type AuditMeta, type Db } from '../../trips/trip.tx';
import { busyIds, busyMessage, complianceIssues } from './assignment.service';
import { inBackground, notifyAssignedWhatsApp } from '../../whatsapp/outbound.service';
import { etaNotice, tellDriverAssigned, tellDriverOff, tellDriverTrip } from '../../notifications/driver-notice';
import { NOTICE } from '../../notifications/notification.kinds';
import { ewbVehicleUpdateNeeded } from '../../eway/eway.query';
import { remainingWindow } from '../fleet/occupancy';

/**
 * Carrier phase 5: on the road. The Traffic Manager records the driver's steps from the load page (plan §7.6).
 * Every write goes through the same shared services as the integration stand-ins (trips/billing.service.ts and
 * trips/exceptions.service.ts), so the shipper sees the same status, data and audit events. The functions here add
 * only the carrier's own checks: it is this carrier's load, the steps come in order, swaps pass the assignment rules.
 */

type EventType = (typeof TRACKING_EVENTS)[number];
const wrongState = (code: string, m: string) => new HttpError(409, code, m);

/**
 * Adds the driver's notice to what runs after commit. These functions are shared with the driver app, which passes
 * `driverId` (checked to be the trip's driver): a driver is never told about their own update.
 */
const tellingDriver = (after: After, driverId: string | undefined, tell: () => Promise<unknown>): After =>
  driverId
    ? after
    : async (meta) => {
        await after(meta);
        await tell();
      };

/**
 * The carrier's own trip. For a driver's call (`driverId`) the trip must also be assigned to that driver; the row is
 * locked first, so a reassignment cannot slip in between this check and the update in the same transaction.
 */
async function ownTrip(tripId: string, carrierId: string, db: Db = prisma, driverId?: string) {
  if (driverId) await db.$queryRaw`SELECT id FROM "Trip" WHERE id = ${tripId} FOR UPDATE`;
  const trip = await loadTrip(tripId, undefined, db);
  if (trip.carrierId !== carrierId || (driverId && trip.driverId !== driverId))
    throw notFound(
      driverId ? 'That shipment is not assigned to you.' : 'That shipment no longer exists, or it is not assigned to your company.',
    );
  return trip;
}

/**
 * Which driver steps are already recorded (from the audit log; there is no separate event table). After a refused
 * delivery the shipper's "deliver again" or "return" (DELIVERY_REATTEMPT) means Reached drop is due again.
 */
export async function trackFlags(tripIds: string[], db: Db = prisma) {
  const rows = tripIds.length
    ? await db.auditLog.findMany({
        where: {
          tripId: { in: tripIds },
          action: { in: ['TRACK_REACHED_PICKUP', 'TRACK_REACHED_DROP', 'DELIVERY_REATTEMPT'] },
        },
        orderBy: { createdAt: 'asc' },
        select: { tripId: true, action: true },
      })
    : [];
  const out = new Map<string, { pickup: boolean; drop: boolean }>();
  for (const r of rows) {
    const f = out.get(r.tripId!) ?? { pickup: false, drop: false };
    if (r.action === 'TRACK_REACHED_PICKUP') f.pickup = true;
    else f.drop = r.action === 'TRACK_REACHED_DROP';
    out.set(r.tripId!, f);
  }
  return out;
}

const EVENT_LABEL: Record<string, string> = {
  TRACK_REACHED_PICKUP: 'Reached pickup',
  TRACK_LOADED: 'Loaded; on the road',
  TRACK_LOCATION: 'Location update',
  TRACK_REACHED_DROP: 'Reached drop',
  DELIVERED: 'Delivered',
};

/** The event timeline of a trip, oldest first. */
export async function eventTimeline(tripId: string) {
  const rows = await prisma.auditLog.findMany({
    where: { tripId, action: { in: Object.keys(EVENT_LABEL) } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((r) => {
    const d = (r.data ?? {}) as Record<string, unknown>;
    const detail =
      r.action === 'DELIVERED'
        ? `${d.goodQty ?? 0} good, ${d.damagedQty ?? 0} damaged${Number(d.shortQty) ? `, ${d.shortQty} missing` : ''}${d.remarks ? `: ${d.remarks}` : ''}`
        : null;
    return {
      type: r.action.replace('TRACK_', ''),
      label: EVENT_LABEL[r.action],
      at: r.createdAt,
      location: (d.location as string | null) ?? null,
      eta: (d.eta as string | null) ?? null,
      detail,
    };
  });
}

/** Optional reason for a delay, written with the event. Required when the new ETA slips (see reasonRequired). */
export type EventReason = { category: string; note: string | null };
export type EventInput = { type: EventType; location: string | null; eta: Date | null; reason?: EventReason | null };

/** A new ETA later than the shipper's delivery time (or slipping past the last ETA) needs a reason; the server decides, the form only hints. */
function requireReason(trip: { promisedEta: Date | null; eta: Date | null }, eta: Date | null, reason?: EventReason | null) {
  if (eta && !reason && reasonRequired(trip, eta))
    throw new HttpError(422, 'REASON_REQUIRED', 'Say why the arrival time has moved.', {
      category: 'Pick a reason for the delay.',
    });
}

/** The checks of a driver step (order, needed location or ETA), with nothing written. */
export async function planEvent(tripId: string, carrierId: string, d: EventInput, db: Db = prisma, driverId?: string) {
  const trip = await ownTrip(tripId, carrierId, db, driverId);
  const flags = (await trackFlags([trip.id], db)).get(trip.id) ?? { pickup: false, drop: false };
  let location = d.location;
  if (d.type === 'REACHED_PICKUP') {
    if (flags.pickup) throw wrongState('ALREADY_RECORDED', 'Reached pickup is already recorded.');
    location = location ?? trip.pickupAddress?.name ?? null;
  } else if (d.type === 'LOADED') {
    if (trip.status === 'READY_FOR_PICKUP' && !flags.pickup)
      throw wrongState('OUT_OF_ORDER', 'Record “Reached pickup” first.');
    location = location ?? trip.pickupAddress?.name ?? null;
  } else if (d.type === 'LOCATION') {
    if (!location) throw badRequest('Enter where the truck is.', { location: 'Enter where the truck is.' });
  } else if (d.type === 'REACHED_DROP') {
    if (flags.drop) throw wrongState('ALREADY_RECORDED', 'Reached drop is already recorded.');
    location = location ?? trip.dropAddress?.name ?? null;
  }
  const eta = d.eta ?? (d.type === 'LOADED' ? trip.eta : null);
  requireReason(trip, d.eta, d.reason);
  return { trip, location, eta };
}

export async function recordEventTx(
  db: Db,
  tripId: string,
  carrierId: string,
  by: Actor,
  d: EventInput,
  driverId?: string,
): Promise<After> {
  const { trip, location, eta } = await planEvent(tripId, carrierId, d, db, driverId);
  const after = await trackingEventTx(db, trip.id, d.type, location, eta, by.id);
  // The reason commits with the event; the shipper is told once the transaction has committed.
  const reason = d.reason
    ? await recordReasonTx(
        db,
        trip,
        'CARRIER',
        { id: by.id, name: by.name, companyId: carrierId },
        { ...d.reason, eta: d.eta },
      )
    : null;
  const moved = !!d.eta && d.eta.getTime() !== trip.eta?.getTime();
  const notice = {
    REACHED_PICKUP: [NOTICE.REACHED_PICKUP, 'reached pickup'],
    LOADED: [NOTICE.IN_TRANSIT, 'loaded, on the road'],
    REACHED_DROP: [NOTICE.REACHED_DROP, 'reached drop'],
    // A location on its own tells the driver nothing: they are in the truck. A moved arrival time does.
    LOCATION: moved ? [NOTICE.ETA_UPDATED, etaNotice(d.eta!)] : null,
  }[d.type];
  const told = notice ? tellingDriver(after, driverId, () => tellDriverTrip(trip.driverId, trip, notice[0]!, notice[1]!)) : after;
  if (!reason) return told;
  return async (meta) => {
    await told(meta);
    await reason.after(meta);
  };
}

export const recordEvent = (tripId: string, carrierId: string, by: Actor, d: EventInput, driverId?: string) =>
  inTx((db) => recordEventTx(db, tripId, carrierId, by, d, driverId));

/**
 * `otp`: the delivery code the consignee received at Reached drop (not needed once the shipper confirmed receipt).
 * Good + damaged + missing must equal the packages booked. Photos are optional (damage, short-landing).
 */
export type DeliveredInput = {
  goodQty: number;
  damagedQty: number;
  shortQty?: number;
  remarks: string | null;
  otp?: string | null;
  photos?: Photo[];
};

/** The checks of the delivery (reached drop, units entered), with nothing written. */
export async function checkDelivered(tripId: string, carrierId: string, d: DeliveredInput, db: Db = prisma, driverId?: string) {
  const trip = await ownTrip(tripId, carrierId, db, driverId);
  if (trip.status === 'IN_TRANSIT') {
    const flags = (await trackFlags([trip.id], db)).get(trip.id);
    if (!flags?.drop) throw wrongState('OUT_OF_ORDER', 'Record “Reached drop” before delivery.');
  }
  checkQuantities(trip.materials, { goodQty: d.goodQty, damagedQty: d.damagedQty, shortQty: d.shortQty ?? 0 });
  return trip;
}

/** The delivery's checks and the counted code try, before the delivery's transaction (see claimDeliveryTry). */
async function tryDeliveryCode(tripId: string, carrierId: string, d: DeliveredInput, driverId?: string) {
  const trip = await checkDelivered(tripId, carrierId, d, prisma, driverId);
  await claimDeliveryTry(trip.id, d.otp ?? null);
}

export async function markDeliveredTx(
  db: Db,
  tripId: string,
  carrierId: string,
  by: Actor,
  d: DeliveredInput,
  driverId?: string,
  /** markDelivered counts the try before opening the transaction; a caller with its own transaction leaves this out. */
  tried = false,
): Promise<After> {
  if (!tried) await tryDeliveryCode(tripId, carrierId, d, driverId);
  const trip = await checkDelivered(tripId, carrierId, d, db, driverId);
  await checkDeliveryCode(db, trip.id, d.otp ?? null);
  const after = await deliveredTx(
    db,
    trip.id,
    { goodQty: d.goodQty, damagedQty: d.damagedQty, shortQty: d.shortQty ?? 0, remarks: d.remarks },
    by.id,
  );
  // The driver's pay for this trip is fixed here, in the same transaction as the delivery.
  await fixAllowance(db, trip.id);
  if (d.photos?.length) await savePhotos(db, trip.id, carrierId, 'DELIVERY', d.photos, by.id);
  return tellingDriver(after, driverId, () => tellDriverTrip(trip.driverId, trip, NOTICE.DELIVERED, 'marked delivered'));
}

export async function markDelivered(tripId: string, carrierId: string, by: Actor, d: DeliveredInput, driverId?: string) {
  await tryDeliveryCode(tripId, carrierId, d, driverId);
  await inTx((db) => markDeliveredTx(db, tripId, carrierId, by, d, driverId, true));
}

// ---------- problems on the road ----------

export interface ProposalInput {
  fix: Proposal['fix'];
  label: string;
  newEta: Date | null;
  extraCost: number;
  payer: Proposal['payer'];
  swap: { truckId: string; driverId: string; override: { reason: string } | null } | null;
}

/** A swap moves to a truck and driver that pass the same checks as an assignment (execution.service.ts assignTruck). */
async function swapTarget(
  trip: Awaited<ReturnType<typeof ownTrip>>,
  carrierId: string,
  by: Actor,
  s: NonNullable<ProposalInput['swap']>,
  recorded = false,
  db: Db = prisma,
  /** When given, the override audit is queued here to run after commit instead of being written now. */
  deferred?: After[],
) {
  const [truck, driver] = await Promise.all([
    db.truck.findFirst({ where: { id: s.truckId, carrierId } }),
    db.driver.findFirst({ where: { id: s.driverId, carrierId } }),
  ]);
  if (!truck) throw badRequest('Pick one of your trucks.', { truckId: 'Pick one of your trucks.' });
  if (!driver) throw badRequest('Pick one of your drivers.', { driverId: 'Pick one of your drivers.' });
  if (!truck.isActive) throw badRequest('That truck is deactivated.', { truckId: 'That truck is deactivated.' });
  if (!driver.isActive) throw badRequest('That driver is deactivated.', { driverId: 'That driver is deactivated.' });
  const busy = await busyIds(carrierId, trip.id, db, remainingWindow(trip));
  if (busy.truck.has(truck.id))
    throw new HttpError(
      409,
      'TRUCK_BUSY',
      busyMessage(formatTruckNumber(truck.number), busy.truck.get(truck.id)!),
    );
  if (busy.leave.has(driver.id))
    throw new HttpError(409, 'DRIVER_ON_LEAVE', `${driver.name} is on leave ${busy.leave.get(driver.id)!.text}.`);
  if (busy.driver.has(driver.id))
    throw new HttpError(409, 'DRIVER_BUSY', busyMessage(driver.name, busy.driver.get(driver.id)!));
  const issues = complianceIssues(truck, driver, trip.truckType);
  let override: { reason: string; by: string } | null = null;
  if (issues.length) {
    if (!s.override)
      throw new HttpError(
        409,
        'COMPLIANCE_BLOCKED',
        `Cannot swap: ${issues.join('; ')}. Only the owner can override with a reason.`,
        { issues: issues.join('; ') },
      );
    if (!recorded && !by.roles.includes('OWNER')) throw forbidden('Only the owner can override a compliance block.');
    override = { reason: s.override.reason, by: by.name };
    if (!recorded) {
      const write = (meta?: AuditMeta) =>
        auditWith(meta)(
          by.id,
          'ASSIGNMENT_OVERRIDE',
          { owner: by.name, truck: formatTruckNumber(truck.number), driver: driver.name, issues, swap: true },
          { tripId: trip.id, reason: s.override!.reason },
        ).then(() => undefined);
      if (deferred) deferred.push(write);
      else await write();
    }
  }
  return {
    truckId: truck.id,
    truckNumber: formatTruckNumber(truck.number),
    driverId: driver.id,
    driverName: driver.name,
    driverPhone: driver.phone,
    override,
  };
}

async function toProposal(
  trip: Awaited<ReturnType<typeof ownTrip>>,
  carrierId: string,
  by: Actor,
  p: ProposalInput,
  db: Db = prisma,
  deferred?: After[],
): Promise<Proposal> {
  const out: Proposal = {
    fix: p.fix,
    label: p.label,
    newEta: p.newEta ? p.newEta.toISOString() : null,
    extraCost: p.extraCost,
    payer: p.payer,
  };
  if (p.fix === 'SWAP') {
    if (!p.swap)
      throw badRequest('Pick the truck and driver to swap to.', {
        'swap.truckId': 'Pick the truck to swap to.',
        'swap.driverId': 'Pick the driver.',
      });
    out.swap = await swapTarget(trip, carrierId, by, p.swap, false, db, deferred);
  }
  return out;
}

/** Checks a proposed fix (a swap passes the assignment rules, without an override) and returns it; nothing is written. */
export async function previewProposal(tripId: string, carrierId: string, by: Actor, p: ProposalInput) {
  return toProposal(await ownTrip(tripId, carrierId), carrierId, by, p);
}

/** Runs queued audits after commit, with the assistant's meta when there is one. */
const runAll =
  (list: After[]): After =>
  async (meta) => {
    for (const f of list) await f(meta);
  };

/** `arrival`: the driver app's new arrival time with its reason and location (the driver proposes no fix of their own). */
export type ProblemInput = {
  kind: (typeof EXCEPTION_KINDS)[number];
  description: string;
  proposal: ProposalInput | null;
  arrival?: { eta: Date; location: string | null; reason: EventReason | null } | null;
};

/** Report a problem on the road. A plain delay with no cost to the shipper is a notice; anything else puts the trip on hold. */
export async function reportProblemTx(
  db: Db,
  tripId: string,
  carrierId: string,
  by: Actor,
  d: ProblemInput,
  driverId?: string,
): Promise<{ exceptionId: string; after: After }> {
  const trip = await ownTrip(tripId, carrierId, db, driverId);
  const queued: After[] = [];
  // The driver's new arrival time travels as the same notice-only fix the carrier's delay form sends: it writes eta only.
  const late = d.arrival ?? null;
  if (late) requireReason(trip, late.eta, late.reason);
  const fix: ProposalInput | null = late
    ? { fix: 'WAIT', label: 'Delayed; new ETA given', newEta: late.eta, extraCost: 0, payer: 'CARRIER', swap: null }
    : d.proposal;
  const proposal = fix ? await toProposal(trip, carrierId, by, fix, db, queued) : null;
  const r = await reportExceptionTx(db, trip.id, d.kind, d.description, proposal, by.id);
  if (late?.location) queued.push(await trackingEventTx(db, trip.id, 'LOCATION', late.location, null, by.id));
  if (late?.reason)
    queued.push((await recordReasonTx(db, trip, 'CARRIER', { id: by.id, name: by.name, companyId: carrierId }, { ...late.reason, eta: late.eta })).after);
  // One notice: a plain delay (the trip keeps moving) or a hold, whether or not a fix came with it.
  const delay = d.kind === 'DELAY' && (await db.tripException.findUnique({ where: { id: r.exceptionId } }))?.status === 'NOTICE';
  const told = tellingDriver(runAll([...queued, r.after]), driverId, () =>
    tellDriverTrip(
      trip.driverId,
      trip,
      delay ? NOTICE.TRIP_DELAYED : NOTICE.TRIP_ON_HOLD,
      delay ? 'delay reported' : `on hold: ${d.kind.toLowerCase().replace(/_/g, ' ')}`,
      d.description,
    ),
  );
  return { exceptionId: r.exceptionId, after: told };
}

export async function reportProblem(
  tripId: string,
  carrierId: string,
  by: Actor,
  d: ProblemInput,
  driverId?: string,
) {
  return (await inTxValue((db) => reportProblemTx(db, tripId, carrierId, by, d, driverId))).exceptionId;
}

async function ownException(exceptionId: string, carrierId: string, db: Db = prisma) {
  const ex = await db.tripException.findUnique({ where: { id: exceptionId } });
  if (!ex) throw notFound('No such problem.');
  const trip = await ownTrip(ex.tripId, carrierId, db);
  if (ex.kind === 'REFUSED')
    throw wrongState('SHIPPER_DECIDES', 'The shipper decides what happens after a refused delivery.');
  return { ex, trip };
}

/** Propose (or re-propose after a rejection) the fix. Costs charged to the shipper wait for the shipper's decision. */
export async function proposeCarrierFixTx(
  db: Db,
  exceptionId: string,
  carrierId: string,
  by: Actor,
  p: ProposalInput,
): Promise<After> {
  const { ex, trip } = await ownException(exceptionId, carrierId, db);
  const queued: After[] = [];
  const proposal = await toProposal(trip, carrierId, by, p, db, queued);
  queued.push(await proposeFixTx(db, ex.id, proposal, by.id));
  queued.push(() => tellDriverTrip(trip.driverId, trip, NOTICE.FIX_PROPOSED, `fix proposed: ${proposal.label}`));
  return runAll(queued);
}

export const proposeCarrierFix = (exceptionId: string, carrierId: string, by: Actor, p: ProposalInput) =>
  inTx((db) => proposeCarrierFixTx(db, exceptionId, carrierId, by, p));

/** The fix is done: back on the road. After a swap the trip moves to the new truck and driver, checked again first. */
export async function resumeTripTx(
  db: Db,
  exceptionId: string,
  carrierId: string,
  by: Actor,
  d: { newEta: Date | null },
): Promise<After> {
  const { ex, trip } = await ownException(exceptionId, carrierId, db);
  const p = ex.proposal as unknown as Proposal | null;
  if (!['OPEN', 'APPROVED'].includes(ex.status)) {
    throw wrongState(
      'NOT_APPROVED',
      ex.status === 'AWAITING_SHIPPER'
        ? 'The shipper has not approved this fix yet.'
        : ex.status === 'REJECTED'
          ? 'The shipper rejected this fix. Propose another.'
          : 'This problem is not open.',
    );
  }
  if (!p) throw wrongState('NO_PROPOSAL', 'Propose a fix first.');
  let truckNumber: string | null = null;
  if (p.fix === 'SWAP' && p.swap) {
    // Papers can lapse between the proposal and the swap: run the assignment check again. An owner override on the proposal still stands.
    await swapTarget(
      trip,
      carrierId,
      by,
      {
        truckId: p.swap.truckId,
        driverId: p.swap.driverId,
        override: p.swap.override ? { reason: p.swap.override.reason } : null,
      },
      true,
      db,
    );
    truckNumber = p.swap.truckNumber;
  }
  const after = await resolveExceptionTx(db, ex.id, { newEta: d.newEta, truckNumber }, by.id);
  if (p.fix === 'SWAP' && p.swap) {
    await db.trip.update({
      where: { id: trip.id },
      data: {
        truckId: p.swap.truckId,
        driverId: p.swap.driverId,
        driverName: p.swap.driverName,
        driverPhone: p.swap.driverPhone,
      },
    });
    if (trip.driverId !== p.swap.driverId)
      return async (meta) => {
        await after(meta);
        await tellDriverOff(trip.driverId, trip);
        await tellDriverAssigned(p.swap!.driverId, trip, p.swap!.truckNumber);
      inBackground(notifyAssignedWhatsApp(p.swap!.driverId, trip, p.swap!.truckNumber));
      };
  }
  return async (meta) => {
    await after(meta);
    await tellDriverTrip(trip.driverId, trip, NOTICE.TRIP_RESUMED, `resumed: back on the road${d.newEta ? `, ${etaNotice(d.newEta)}` : ''}`);
  };
}

/** Back on the road. After a swap, returns the e-way bills that now name another vehicle (no provider call is made). */
export async function resumeTrip(exceptionId: string, carrierId: string, by: Actor, d: { newEta: Date | null }) {
  await inTx((db) => resumeTripTx(db, exceptionId, carrierId, by, d));
  const ex = await prisma.tripException.findUnique({ where: { id: exceptionId }, select: { tripId: true } });
  return { ewbVehicleUpdateNeeded: ex ? await ewbVehicleUpdateNeeded(ex.tripId) : [] };
}

// ---------- POD and claims ----------

/** The signed POD: the LR number as printed on the signed copy (checked against the LR) and an optional link to the photo. */
export type PodInput = {
  lrNumber: string;
  photoUrl: string | null;
  remarks: string | null;
  photo?: { data: Buffer; ext: string; mimeType: string; fileName: string };
  /** A driver's photo is never QR-checked here: the flag stays false so a person reviews the POD. */
  unverified?: boolean;
};

/** The checks of a POD upload (delivered, none yet) and whether the LR number matches, with nothing written. */
export async function checkPod(
  tripId: string,
  carrierId: string,
  lrNumber: string,
  db: Db = prisma,
  driverId?: string,
  unverified = false,
) {
  const trip = await ownTrip(tripId, carrierId, db, driverId);
  if (trip.status !== 'DELIVERED')
    throw wrongState('WRONG_STATE', 'A POD can be uploaded once the shipment is delivered.');
  if (trip.documents.some((x) => x.kind === 'POD' && !x.isVoid))
    throw wrongState('DUPLICATE', 'The POD is already uploaded and with the shipper.');
  const lr = trip.documents.find((x) => x.kind === 'LR' && !x.isVoid);
  const matched =
    !unverified &&
    !!lr?.number && lr.number.replace(/\s+/g, '').toLowerCase() === lrNumber.replace(/\s+/g, '').toLowerCase();
  return { trip, matched };
}

export async function uploadPodTx(
  db: Db,
  tripId: string,
  carrierId: string,
  by: Actor,
  d: PodInput,
  driverId?: string,
): Promise<After> {
  const { trip, matched } = await checkPod(tripId, carrierId, d.lrNumber, db, driverId, d.unverified);
  const told = (after: After) =>
    tellingDriver(after, driverId, () => tellDriverTrip(trip.driverId, trip, NOTICE.POD_UPLOADED, 'POD uploaded'));
  if (!d.photo)
    return told(await podReceivedTx(db, trip.id, { qrMatched: matched, remarks: d.remarks, photoUrl: d.photoUrl }, by.id));
  // The photo is stored first; if the POD itself is refused the stored file is removed again.
  const key = await storage.save(d.photo.data, d.photo.ext);
  try {
    const after = await podReceivedTx(
      db,
      trip.id,
      { qrMatched: matched, remarks: d.remarks, photoUrl: STORED_POD_PHOTO },
      by.id,
    );
    await db.fileUpload.create({
      data: {
        companyId: carrierId,
        ownerType: 'TRIP_POD',
        ownerId: trip.id,
        docKey: 'POD',
        fileName: d.photo.fileName.slice(0, 120),
        mimeType: d.photo.mimeType,
        size: d.photo.data.length,
        storageKey: key,
        uploadedById: by.id,
      },
    });
    return told(after);
  } catch (err) {
    await storage.delete(key);
    throw err;
  }
}

export const uploadPod = (tripId: string, carrierId: string, by: Actor, d: PodInput, driverId?: string) =>
  inTx((db) => uploadPodTx(db, tripId, carrierId, by, d, driverId));

export async function respondClaimTx(
  db: Db,
  claimId: string,
  carrierId: string,
  by: Actor,
  accept: boolean,
  note: string | null,
): Promise<After> {
  const claim = await db.claim.findFirst({ where: { id: claimId, trip: { carrierId } } });
  if (!claim) throw notFound('That claim no longer exists.');
  if (!accept && !note)
    throw badRequest('Say why you dispute it.', {
      note: 'Say why you dispute this claim, so the shipper can review it.',
    });
  return claimResponseTx(db, claim.id, accept, note, by.id);
}

export const respondClaim = (claimId: string, carrierId: string, by: Actor, accept: boolean, note: string | null) =>
  inTx((db) => respondClaimTx(db, claimId, carrierId, by, accept, note));
