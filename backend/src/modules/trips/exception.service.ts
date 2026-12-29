import { markInsightsStale } from '../../lib/insight-records';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError, badRequest, forbidden, notFound } from '../../errors/http-error';
import { fromRow, materialSummary, sameMaterials, toMaterialRows, type MaterialInput } from './material.mapper';
import { inr } from '../../utils/format.utils';
import { IST_TIME_ZONE } from '../../constants/time.constants';
import type { ShipperActor } from './trip.types';
import { toNumber } from '../../utils/number.utils';
import { loadTrip, restartOffers, type TripFull } from '../tender/tender.service';
import { auditWith, inTx, inTxValue, type After, type AuditMeta, type Db } from './trip.tx';
import { notifyCarrier, notifyOfferToCarrier, shortTitle, tellShipper, whenText } from '../notifications/notification.service';
import { syncGoodsInvoices } from './goods-invoice.service';
import type { InvoiceHeaderInput } from './invoice.validation';
import { NOTICE } from '../notifications/notification.kinds';
import { tellDriverCancelled, tellDriverRescheduled, tellDriverTrip } from '../notifications/driver-notice';
import { deliveryProblem, deliveryText } from './delivery-time';
import { freeCarriers, workedWith } from './availability.service';
import { loadWindow } from '../carrier/fleet/occupancy';

/*
 * Phase 5: when things don't go to plan (BRD §4.9, §5 "On hold" / "Cancelled", §6 Bids).
 * Cancel and edit a booking, extend an offer's response time, and handle problems on the road.
 */

const conflictWith = (code: string, message: string) => new HttpError(409, code, message);
const OPEN_QUOTES = ['QUOTES_REQUESTED', 'QUOTES_RECEIVED'];
const DONE = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED'];
const ON_ROAD = ['IN_TRANSIT', 'ON_HOLD'];

// ---------- cancel ----------

export const CANCEL_REASONS = ['ORDER_CANCELLED', 'WRONG_DETAILS', 'OTHER_MODE', 'NO_SUITABLE_QUOTE', 'OTHER'] as const;
export const CANCEL_REASON_LABEL: Record<string, string> = {
  ORDER_CANCELLED: 'Order cancelled by the customer',
  WRONG_DETAILS: 'Wrong details, will rebook',
  OTHER_MODE: 'Moved to another mode or vendor',
  NO_SUITABLE_QUOTE: 'No suitable quote',
  OTHER: 'Other',
};

/** The e-way bills a cancel has to deal with: live ones only (PENDING and ACTIVE). */
export type LiveEwb = { number: string | null; source: string };

/** Live e-way bills of a trip, for cancelPreview and cancelTripTx. */
export const liveEwbs = (db: Db, tripId: string): Promise<LiveEwb[]> =>
  db.ewayBill.findMany({
    where: { tripId, status: { in: ['PENDING', 'ACTIVE'] } },
    select: { number: true, source: true },
  });

/** What cancelling will do, in plain words; shown in the dialog before anything happens. */
export function cancelPreview(trip: TripFull, role: string, ewbs: LiveEwb[] = []) {
  if (DONE.includes(trip.status))
    return {
      allowed: false,
      roleOnly: false,
      reason: 'Delivered, billed or closed shipments cannot be cancelled.',
      consequences: [] as string[],
    };
  const onRoad = ON_ROAD.includes(trip.status);
  if (onRoad && role !== 'LOGISTICS_HEAD') {
    return {
      allowed: false,
      roleOnly: true,
      reason: 'The goods are on the truck. Only the logistics head can cancel now.',
      consequences: [] as string[],
    };
  }
  const c: string[] = [];
  const live = trip.quotes.filter((q) => ['REQUESTED', 'ACCEPTED', 'QUOTED'].includes(q.status));
  if (OPEN_QUOTES.includes(trip.status) && live.length)
    c.push(
      `${live.map((q) => q.carrier.name).join(', ')} ${live.length > 1 ? 'are' : 'is'} told the ${live.length > 1 ? 'offers are' : 'offer is'} withdrawn.`,
    );
  if (trip.carrierId) c.push(`${trip.carrier?.name} is told the award is cancelled.`);
  const lr = trip.documents.find((d) => d.kind === 'LR' && !d.isVoid);
  if (lr) c.push(`LR ${lr.number} is marked void. The number is never reused.`);
  else c.push('No LR has been issued yet, so nothing is voided.');
  const manual = ewbs.filter((e) => e.source === 'MANUAL');
  const gov = ewbs.filter((e) => e.source !== 'MANUAL');
  if (manual.length)
    c.push(`E-way bill ${manual.map((e) => e.number).join(', ')} entered by the carrier is marked void here.`);
  if (gov.length)
    c.push(
      `E-way bill ${gov.map((e) => e.number).join(', ')} stays valid with the government until the carrier cancels it. ${trip.carrier?.name ?? 'The carrier'} is told to cancel within 24 hours of generating it; after that it can only expire.`,
    );
  if (onRoad) c.push('The goods are on the truck: agree the return and any charges with the carrier directly.');
  if (trip.carrierId && !onRoad)
    c.push('Any cancellation charge follows your agreement with the carrier; none is calculated here.');
  return { allowed: true, roleOnly: false, reason: null, consequences: c };
}

const etaText = (d: Date | string) =>
  new Date(d).toLocaleString('en-GB', { timeZone: IST_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' });

/** The shipper hears of a fix; one that costs them money waits for their decision. */
async function tellFixProposed(trip: { id: string; number: string; shipperId: string }, p: Proposal, title?: string) {
  await tellShipper(trip.shipperId, {
    kind: NOTICE.FIX_PROPOSED,
    tripId: trip.id,
    title: shortTitle(title ?? `${trip.number} fix proposed: ${p.label}`),
    body: needsShipper(p) ? `Extra cost ${inr(p.extraCost)}: your approval is needed.` : 'No extra cost to you.',
  });
}

/**
 * Cancel, edit and extend take the trip row before anything under it (offers, approvals, documents), in one order, so two
 * of them cannot deadlock, and what they read is what they change.
 */
async function lockTrip(db: Db, tripId: string, shipperId: string) {
  await db.$queryRaw`SELECT id FROM "Trip" WHERE id = ${tripId} AND "shipperId" = ${shipperId} FOR UPDATE`;
}

/** Cancel: the state change for a caller's own transaction. `after` audits and tells the carrier. */
export async function cancelTripTx(
  db: Db,
  tripId: string,
  shipperId: string,
  actor: ShipperActor,
  reasonCode: string,
  note: string | null,
): Promise<After> {
  await lockTrip(db, tripId, shipperId);
  const trip = await loadTrip(tripId, shipperId, db);
  const ewbs = await liveEwbs(db, trip.id);
  const p = cancelPreview(trip, actor.role, ewbs);
  if (!p.allowed) throw p.roleOnly ? forbidden(p.reason!) : conflictWith('WRONG_STATE', p.reason!);
  const reason = `${CANCEL_REASON_LABEL[reasonCode]}${note ? `: ${note}` : ''}`;
  const now = new Date();
  await db.quote.updateMany({
    where: { tripId: trip.id, status: { in: ['QUEUED', 'REQUESTED', 'ACCEPTED', 'QUOTED'] } },
    data: { status: 'WITHDRAWN' },
  });
  await db.approval.updateMany({
    where: { tripId: trip.id, status: 'PENDING' },
    data: { status: 'REJECTED', approverId: actor.id, reason: 'Shipment cancelled', decidedAt: now },
  });
  await db.document.updateMany({ where: { tripId: trip.id, kind: 'LR' }, data: { isVoid: true } });
  // Carrier-typed e-way bills are only a record here: void them. Government ones stay until the carrier cancels.
  await db.ewayBill.updateMany({
    where: { tripId: trip.id, source: 'MANUAL', status: { in: ['PENDING', 'ACTIVE'] } },
    data: { status: 'VOID' },
  });
  const govEwbs = ewbs.filter((e) => e.source !== 'MANUAL' && e.number);
  await db.tripException.updateMany({
    where: { tripId: trip.id, status: { notIn: ['RESOLVED', 'NOTICE'] } },
    data: { status: 'RESOLVED', resolvedAt: now },
  });
  await db.trip.update({
    where: { id: trip.id },
    data: { status: 'CANCELLED', cancelledAt: now, cancelledById: actor.id, cancelReason: reason },
  });
  // Pre-update snapshot: the awarded carrier, or every carrier still holding an open offer or quote.
  const holders = new Set<string>(
    trip.carrierId
      ? [trip.carrierId]
      : trip.quotes.filter((q) => ['REQUESTED', 'ACCEPTED', 'QUOTED'].includes(q.status)).map((q) => q.carrierId),
  );
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(
      actor.id,
      'TRIP_CANCELLED',
      { from: trip.status, consequences: p.consequences },
      { tripId: trip.id, reason },
    );
    for (const holder of holders)
      await notifyCarrier(holder, {
        kind: 'TRIP_CANCELLED',
        tripId: trip.id,
        title: `${trip.number} was cancelled by the shipper`,
        body: reason,
      });
    for (const e of ewbs.filter((x) => x.source === 'MANUAL'))
      await audit('system', 'EWB_VOIDED', { number: e.number, why: 'shipment cancelled' }, { tripId: trip.id });
    if (trip.carrierId && govEwbs.length)
      await notifyCarrier(trip.carrierId, {
        kind: 'EWB_CANCEL_DUE',
        tripId: trip.id,
        title: `${trip.number}: cancel e-way bill ${govEwbs.map((e) => e.number).join(', ')}`,
        body: 'The shipment was cancelled. An e-way bill can be cancelled only within 24 hours of generating it.',
      });
    await tellDriverCancelled(trip.driverId, trip);
  };
}

export function cancelTrip(
  tripId: string,
  shipperId: string,
  actor: ShipperActor,
  reasonCode: string,
  note: string | null,
) {
  return inTx((db) => cancelTripTx(db, tripId, shipperId, actor, reasonCode, note));
}

// ---------- edit ----------

export interface BookingEdit {
  pickupDate?: string;
  /** "YYYY-MM-DDTHH:mm" India time. Without it, a new pickup date moves the delivery time by the same number of days. */
  expectedDeliveryAt?: string;
  weightTonnes?: number;
  /** Replaces the whole cargo list; Trip.material is rewritten from the names. */
  materials?: MaterialInput[];
  /** Optional invoice header fields keyed by invoice number (see goods-invoice.service). */
  invoices?: InvoiceHeaderInput[];
  oversized?: boolean;
  receiverContact?: string | null;
  reference?: string | null;
  notes?: string | null;
}

/**
 * The delivery time an edit sets, or null when it stays. A given time is checked against the (new) pickup; a new pickup
 * date alone moves the time by the same number of days.
 */
function newDelivery(trip: TripFull, e: BookingEdit, dateChanged: boolean): Date | null {
  const oldDay = trip.pickupDate?.toISOString().slice(0, 10);
  const moved =
    dateChanged && oldDay && trip.promisedEta
      ? new Date(trip.promisedEta.getTime() + (Date.parse(e.pickupDate!) - Date.parse(oldDay)))
      : null;
  if (e.expectedDeliveryAt === undefined) return moved;
  // A time the shipper gives wins over moving it with the pickup, also when it is the old one.
  const at = new Date(`${e.expectedDeliveryAt}:00+05:30`);
  const same = at.getTime() === trip.promisedEta?.getTime();
  if (same && !dateChanged) return null;
  const refuse = (message: string) => badRequest(message, { expectedDeliveryAt: message });
  if (trip.deliveredAt) throw conflictWith('LOCKED', 'The shipment is delivered: its expected delivery time is fixed.');
  const day = e.pickupDate ?? oldDay;
  const time = trip.reportingAt ? deliveryText(trip.reportingAt).slice(11) : '00:00';
  const problem = day ? deliveryProblem(at, new Date(`${day}T${time}:00+05:30`)) : null;
  if (problem) throw refuse(problem);
  if (!same && at.getTime() <= Date.now()) throw refuse('Expected delivery cannot be in the past.');
  return same ? null : at;
}

/**
 * A later delivery time holds the truck longer. Before a truck is assigned on a Contract or Broadcast shipment, the
 * carrier that won it (or one still asked) must be free until then, else it accepts and has nothing to assign.
 */
async function assertCarrierFreeUntil(trip: TripFull, delivery: Date) {
  if (trip.sourcingMode == null || trip.truckId || !trip.pickupDate) return;
  const ids = trip.carrierId ? [trip.carrierId] : trip.quotes.filter((q) => ['REQUESTED', 'QUOTED'].includes(q.status)).map((q) => q.carrierId);
  if (!ids.length) return;
  const day = trip.pickupDate.toISOString().slice(0, 10);
  const held = loadWindow({ pickupDate: trip.pickupDate, promisedEta: delivery }).end;
  const free = await freeCarriers(trip.shipperId, ids, trip.truckType ?? '', trip.weightKg != null ? toNumber(trip.weightKg)! / 1000 : null);
  if (free.on(day, () => held).size) return;
  // A carrier never worked with is not named and nothing is said about its trucks or drivers.
  if ((await workedWith(trip.shipperId, ids)).length < ids.length) {
    const message = 'That delivery date cannot be set on this shipment. Choose an earlier delivery date.';
    throw new HttpError(409, 'DELIVERY_DATE_REFUSED', message, { expectedDeliveryAt: message });
  }
  const what = `free ${trip.truckType ?? 'truck'} and driver until that date`;
  const message = `${trip.carrierId ? `The carrier has no ${what}` : `None of the carriers asked has a ${what}`}. Choose an earlier delivery date.`;
  throw new HttpError(409, 'NO_FREE_CARRIER', message, { expectedDeliveryAt: message });
}

/** Which parts of a booking may still change. Lane, addresses and truck type never: cancel and rebook. */
export function editRules(trip: TripFull) {
  const load = OPEN_QUOTES.includes(trip.status) || trip.status === 'BOOKED';
  const extras = !['CLOSED', 'CANCELLED'].includes(trip.status);
  // A new pickup date can change which rate cards are valid, so offers start again from the lowest carrier.
  return { load, extras, requotes: load && trip.sourcingMode == null };
}

/**
 * Edits a booking. A new pickup date while carriers are being offered the load rebuilds the offer
 * list from the start (prices re-read for that date); weight and materials do not change contract rates.
 */
export async function editBookingTx(db: Db, tripId: string, shipperId: string, actor: ShipperActor, e: BookingEdit) {
  // Locked before reading, so an edit cannot rewrite a date after a delivery was committed meanwhile.
  await lockTrip(db, tripId, shipperId);
  const trip = await loadTrip(tripId, shipperId, db);
  const rules = editRules(trip);
  const dateChanged = e.pickupDate !== undefined && e.pickupDate !== trip.pickupDate?.toISOString().slice(0, 10);
  const loadChanged =
    dateChanged ||
    (e.weightTonnes !== undefined && Math.round(e.weightTonnes * 1000) !== toNumber(trip.weightKg)) ||
    (e.materials !== undefined && !sameMaterials(e.materials, trip.materials.map(fromRow))) ||
    (e.oversized !== undefined && e.oversized !== trip.oversized);
  if (loadChanged && !rules.load)
    throw conflictWith(
      'LOCKED',
      'Date, weight, materials and oversized are fixed once a carrier is awarded. Cancel and rebook to change them.',
    );
  if (!rules.extras) throw conflictWith('LOCKED', 'This shipment is closed.');
  const invoicesGiven = !!e.invoices?.length;
  if (invoicesGiven && !rules.load)
    throw conflictWith('LOCKED', 'Invoice details are changed from the Invoice and tax details card once a carrier is awarded.');
  // Offers on a sourcing-mode trip are tied to the date's rate cards and the carriers asked: no restart path.
  if (dateChanged && trip.sourcingMode != null)
    throw conflictWith('REBOOK', 'The pickup date cannot change on this shipment. Cancel and rebook.');

  const data: Prisma.TripUpdateInput = {
    receiverContact: e.receiverContact === undefined ? undefined : e.receiverContact,
    reference: e.reference === undefined ? undefined : e.reference,
    notes: e.notes === undefined ? undefined : e.notes,
  };
  if (loadChanged) {
    if (e.pickupDate !== undefined) data.pickupDate = new Date(`${e.pickupDate}T00:00:00.000Z`);
    if (e.weightTonnes !== undefined) data.weightKg = new Prisma.Decimal(Math.round(e.weightTonnes * 1000));
    if (e.oversized !== undefined) data.oversized = e.oversized;
    if (e.materials !== undefined) data.material = materialSummary(e.materials);
  }
  const delivery = newDelivery(trip, e, dateChanged);
  if (delivery) data.promisedEta = delivery;
  if (delivery && delivery > (trip.promisedEta ?? delivery)) await assertCarrierFreeUntil(trip, delivery);
  const oversizedNow = e.oversized ?? trip.oversized;
  const cargo = e.materials ?? (loadChanged ? trip.materials.map(fromRow) : null);
  if (cargo && oversizedNow) {
    const fields: Record<string, string> = {};
    cargo.forEach((m, i) => {
      if (!m.dimUnit) fields[`materials.${i}.length`] = 'Enter length, width, height and unit for oversized cargo.';
    });
    if (Object.keys(fields).length) throw badRequest('Oversized cargo needs dimensions on every material.', fields);
  }
  const restart = dateChanged && OPEN_QUOTES.includes(trip.status) && trip.sourcingMode == null;
  const restarted = restart ? await restartOffers(db, trip, e.pickupDate!) : null; // throws NO_CONTRACT_RATE before anything changes
  await db.trip.update({ where: { id: trip.id }, data });
  if (loadChanged && e.materials !== undefined) {
    await db.tripMaterial.deleteMany({ where: { tripId: trip.id } });
    await db.tripMaterial.createMany({ data: toMaterialRows(trip.id, e.materials) });
  }
  if ((loadChanged && e.materials !== undefined) || invoicesGiven) await syncGoodsInvoices(db, trip.id, e.invoices);
  return {
    requoted: restart,
    /** The delivery time as saved. */
    expectedDeliveryAt: delivery ?? trip.promisedEta,
    after: async (meta?: AuditMeta) => {
      markInsightsStale(trip.shipperId, trip.carrierId);
      await restarted?.after(meta);
      await auditWith(meta)(
        actor.id,
        'BOOKING_EDITED',
        { changes: Object.keys(e), requoted: restart, ...(delivery ? { expectedDeliveryAt: { from: trip.promisedEta?.toISOString() ?? null, to: delivery.toISOString() } } : {}) },
        { tripId: trip.id },
      );
      // The awarded carrier, or carriers holding an offer that was not rebuilt. Notes and reference stay internal.
      const changed = [
        dateChanged && 'pickup date',
        e.weightTonnes !== undefined &&
          loadChanged &&
          Math.round(e.weightTonnes * 1000) !== toNumber(trip.weightKg) &&
          'weight',
        e.materials !== undefined && loadChanged && 'cargo',
        e.oversized !== undefined && e.oversized !== trip.oversized && 'oversized flag',
        e.receiverContact !== undefined && e.receiverContact !== trip.receiverContact && 'receiver contact',
        delivery && 'expected delivery',
      ].filter(Boolean) as string[];
      if (dateChanged && trip.driverId) await tellDriverRescheduled(trip.driverId, { ...trip, pickupDate: new Date(`${e.pickupDate}T00:00:00.000Z`) });
      if (delivery && trip.driverId)
        await tellDriverTrip(trip.driverId, trip, NOTICE.TRIP_RESCHEDULED, `delivery now due ${whenText(delivery)}`);
      if (changed.length) {
        const holders = trip.carrierId
          ? [trip.carrierId]
          : restart
            ? []
            : trip.quotes.filter((q) => ['REQUESTED', 'QUOTED'].includes(q.status)).map((q) => q.carrierId);
        const body = [
          dateChanged ? `New pickup date ${e.pickupDate}.` : null,
          delivery ? `Deliver by ${whenText(delivery)}.` : null,
          e.weightTonnes !== undefined && changed.includes('weight') ? `Weight now ${e.weightTonnes} t.` : null,
          `Changed: ${changed.join(', ')}.`,
        ]
          .filter(Boolean)
          .join(' ');
        for (const h of holders)
          await notifyCarrier(h, {
            kind: NOTICE.BOOKING_EDITED,
            tripId: trip.id,
            title: shortTitle(`${trip.number} booking changed: ${changed.join(', ')}`),
            body,
          });
      }
    },
  };
}

export const editBooking = (tripId: string, shipperId: string, actor: ShipperActor, e: BookingEdit) =>
  inTxValue((db) => editBookingTx(db, tripId, shipperId, actor, e));

// ---------- give the offered carrier more time ----------

/**
 * Extends the response time of every open offer (one for the waterfall, all asked carriers for
 * CONTRACT and BROADCAST). Not possible once every carrier has answered.
 */
export async function extendDeadlineTx(db: Db, tripId: string, shipperId: string, actor: ShipperActor, hours: number) {
  await lockTrip(db, tripId, shipperId);
  const trip = await loadTrip(tripId, shipperId, db);
  const offers = trip.status === 'QUOTES_REQUESTED' ? trip.quotes.filter((q) => q.status === 'REQUESTED') : [];
  if (!offers.length)
    throw conflictWith(
      'WRONG_STATE',
      trip.sourcingMode != null
        ? 'There is no open request to extend. Use Broadcast now if no carrier answered.'
        : 'There is no open offer to extend. Use Send again if no carrier accepted.',
    );
  const now = Date.now();
  const until = offers.map((q) => new Date(Math.max(now, q.respondBy?.getTime() ?? now) + hours * 3600_000));
  const deadline = new Date(Math.max(...until.map((d) => d.getTime())));
  for (const [i, q] of offers.entries()) await db.quote.update({ where: { id: q.id }, data: { respondBy: until[i] } });
  await db.trip.update({ where: { id: trip.id }, data: { quoteDeadline: deadline } });
  return {
    deadline,
    carrierName: offers.map((q) => q.carrier.name).join(', '),
    after: async (meta?: AuditMeta) => {
      markInsightsStale(trip.shipperId, trip.carrierId);
      await auditWith(meta)(
        actor.id,
        'DEADLINE_EXTENDED',
        { hours, until: deadline, carriers: offers.length },
        { tripId: trip.id },
      );
      for (const q of offers) await notifyOfferToCarrier(trip.id, q.carrierId, 'OFFER_EXTENDED');
    },
  };
}

export async function extendDeadline(tripId: string, shipperId: string, actor: ShipperActor, hours: number) {
  return (await inTxValue((db) => extendDeadlineTx(db, tripId, shipperId, actor, hours))).deadline;
}

// ---------- problems on the road ----------

export const EXCEPTION_KINDS = ['BREAKDOWN', 'ACCIDENT', 'DELAY', 'OTHER'] as const;
export const FIX_KINDS = ['SWAP', 'WAIT', 'REPAIR', 'TRANSHIP'] as const;

export interface Proposal {
  fix: (typeof FIX_KINDS)[number];
  label: string;
  newEta: string | null;
  extraCost: number;
  payer: 'CARRIER' | 'SHIPPER';
  /** Carrier module: the truck and driver a SWAP moves to (checked against the assignment rules before it is proposed). */
  swap?: {
    truckId: string;
    truckNumber: string;
    driverId: string;
    driverName: string;
    driverPhone: string;
    override?: { reason: string; by: string } | null;
  };
}

const needsShipper = (p: Proposal | null) => !!p && p.payer === 'SHIPPER' && p.extraCost > 0;

async function setProposal(db: Db, exceptionId: string, trip: TripFull, p: Proposal | null) {
  const status = needsShipper(p) ? 'AWAITING_SHIPPER' : 'OPEN';
  await db.tripException.update({
    where: { id: exceptionId },
    data: {
      proposal: p ? (p as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      status,
      decidedById: null,
      decidedAt: null,
      decisionReason: null,
    },
  });
  await db.approval.updateMany({
    where: { tripId: trip.id, kind: 'EXCEPTION', status: 'PENDING' },
    data: { status: 'REJECTED', reason: 'Replaced by a new proposal', decidedAt: new Date() },
  });
  if (status === 'AWAITING_SHIPPER') {
    await db.approval.create({
      data: { tripId: trip.id, companyId: trip.shipperId, kind: 'EXCEPTION', payload: { exceptionId } },
    });
  }
  return status;
}

/**
 * Driver reports a problem (integration point for the driver / exception agent). A plain delay
 * is a notice: the ETA moves, no approval needed (BRD §4.9). Anything else puts the trip on hold.
 */
export async function reportExceptionTx(
  db: Db,
  tripId: string,
  kind: (typeof EXCEPTION_KINDS)[number],
  description: string,
  proposal: Proposal | null,
  by = 'exception-agent',
): Promise<{ exceptionId: string; after: After }> {
  const trip = await loadTrip(tripId, undefined, db);
  if (trip.status !== 'IN_TRANSIT')
    throw conflictWith('WRONG_STATE', 'Problems can be reported for a shipment on the road.');
  if (kind === 'DELAY' && !needsShipper(proposal)) {
    const notice = await db.tripException.create({
      data: {
        tripId: trip.id,
        kind,
        description,
        proposal: proposal ? (proposal as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
        status: 'NOTICE',
        resolvedAt: new Date(),
      },
    });
    if (proposal?.newEta)
      await db.trip.update({
        where: { id: trip.id },
        data: { eta: new Date(proposal.newEta), lastUpdateAt: new Date() },
      });
    return {
      exceptionId: notice.id,
      after: async (meta?: AuditMeta) => {
        markInsightsStale(trip.shipperId, trip.carrierId);
        await auditWith(meta)(
          by,
          'DELAY_NOTICE',
          { description, newEta: proposal?.newEta ?? null },
          { tripId: trip.id },
        );
        await tellShipper(trip.shipperId, {
          kind: NOTICE.TRIP_DELAYED,
          tripId: trip.id,
          title: shortTitle(`${trip.number} delayed${proposal?.newEta ? `: new ETA ${etaText(proposal.newEta)}` : ''}`),
          body: description,
        });
      },
    };
  }
  const ex = await db.tripException.create({ data: { tripId: trip.id, kind, description } });
  await db.trip.update({ where: { id: trip.id }, data: { status: 'ON_HOLD', lastUpdateAt: new Date() } });
  if (proposal) await setProposal(db, ex.id, trip, proposal);
  return {
    exceptionId: ex.id,
    after: async (meta?: AuditMeta) => {
      markInsightsStale(trip.shipperId, trip.carrierId);
      const audit = auditWith(meta);
      await audit(by, 'EXCEPTION_REPORTED', { kind, description }, { tripId: trip.id });
      // With a fix attached, the one FIX_PROPOSED notice below covers both.
      if (!proposal)
        await tellShipper(trip.shipperId, {
          kind: NOTICE.TRIP_ON_HOLD,
          tripId: trip.id,
          title: shortTitle(`${trip.number} on hold: ${kind.toLowerCase().replace(/_/g, ' ')}`),
          body: description,
        });
      if (proposal) {
        await audit(
          by,
          'FIX_PROPOSED',
          { label: proposal.label, extraCost: proposal.extraCost, payer: proposal.payer },
          { tripId: trip.id },
        );
        await tellFixProposed(
          trip,
          proposal,
          `${trip.number} on hold (${kind.toLowerCase().replace(/_/g, ' ')}): ${proposal.label}`,
        );
      }
    },
  };
}

export async function reportException(
  tripId: string,
  kind: (typeof EXCEPTION_KINDS)[number],
  description: string,
  proposal: Proposal | null,
  by?: string,
) {
  await inTxValue((db) => reportExceptionTx(db, tripId, kind, description, proposal, by));
}

export async function proposeFixTx(
  db: Db,
  exceptionId: string,
  proposal: Proposal,
  by = 'exception-agent',
): Promise<After> {
  const ex = await db.tripException.findUnique({ where: { id: exceptionId } });
  if (!ex) throw notFound('No such exception.');
  if (ex.kind === 'REFUSED') throw conflictWith('SHIPPER_DECIDES', 'The shipper decides what happens after a refusal.');
  if (!['OPEN', 'AWAITING_SHIPPER', 'REJECTED'].includes(ex.status))
    throw conflictWith('WRONG_STATE', 'This problem is already being fixed or resolved.');
  const trip = await loadTrip(ex.tripId, undefined, db);
  await setProposal(db, ex.id, trip, proposal);
  return async (meta) => {
    await auditWith(meta)(
      by,
      'FIX_PROPOSED',
      { label: proposal.label, extraCost: proposal.extraCost, payer: proposal.payer },
      { tripId: trip.id },
    );
    await tellFixProposed(trip, proposal);
  };
}

export const proposeFix = (exceptionId: string, proposal: Proposal, by?: string) =>
  inTx((db) => proposeFixTx(db, exceptionId, proposal, by));

/** Shipper approves or rejects a fix that costs the shipper money. */
export async function decideFixTx(
  db: Db,
  tripId: string,
  shipperId: string,
  actor: ShipperActor,
  approve: boolean,
  reason: string | null,
): Promise<After> {
  const trip = await loadTrip(tripId, shipperId, db);
  const ex = trip.exceptions.find((x) => x.status === 'AWAITING_SHIPPER');
  if (!ex) throw conflictWith('WRONG_STATE', 'There is no fix waiting for your decision.');
  const p = ex.proposal as unknown as Proposal;
  if (approve) {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
    const limit = toNumber(u.approvalLimit);
    if (limit == null) throw forbidden("Your role can't approve extra costs.");
    if (p.extraCost > limit) throw forbidden(`${inr(p.extraCost)} is above your approval limit of ${inr(limit)}.`);
  } else if (!reason) {
    throw new HttpError(400, 'VALIDATION_FAILED', 'Please fix the highlighted fields.', {
      reason: 'Say why, so the carrier can propose something else.',
    });
  }
  const now = new Date();
  await db.tripException.update({
    where: { id: ex.id },
    data: {
      status: approve ? 'APPROVED' : 'REJECTED',
      decidedById: actor.id,
      decidedAt: now,
      decisionReason: reason,
    },
  });
  await db.approval.updateMany({
    where: { tripId: trip.id, kind: 'EXCEPTION', status: 'PENDING' },
    data: { status: approve ? 'APPROVED' : 'REJECTED', approverId: actor.id, reason, decidedAt: now },
  });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(
      actor.id,
      approve ? 'FIX_APPROVED' : 'FIX_REJECTED',
      { label: p.label, extraCost: p.extraCost },
      { tripId: trip.id, reason: reason ?? undefined },
    );
    await notifyCarrier(trip.carrierId, {
      kind: approve ? 'FIX_APPROVED' : 'FIX_REJECTED',
      tripId: trip.id,
      title: `${trip.number}: shipper ${approve ? 'approved' : 'rejected'} the fix "${p.label}"`,
      body: reason ?? undefined,
    });
    // Neutral words, no amount and no note: the driver must not learn that the shipper was asked to pay.
    await tellDriverTrip(
      trip.driverId,
      trip,
      approve ? 'FIX_APPROVED' : 'FIX_REJECTED',
      approve ? `go ahead with the fix: ${p.label}` : 'wait for your transporter, the plan is changing',
    );
  };
}

export const decideFix = (
  tripId: string,
  shipperId: string,
  actor: ShipperActor,
  approve: boolean,
  reason: string | null,
) => inTx((db) => decideFixTx(db, tripId, shipperId, actor, approve, reason));

/** Carrier has carried out the fix: back on the road with the new ETA (and truck, after a swap). */
export async function resolveExceptionTx(
  db: Db,
  exceptionId: string,
  d: { newEta: Date | null; truckNumber: string | null },
  by = 'exception-agent',
): Promise<After> {
  const ex = await db.tripException.findUnique({ where: { id: exceptionId } });
  if (!ex) throw notFound('No such exception.');
  if (ex.kind === 'REFUSED') throw conflictWith('SHIPPER_DECIDES', 'The shipper decides what happens after a refusal.');
  if (!['OPEN', 'APPROVED'].includes(ex.status))
    throw conflictWith(
      'NOT_APPROVED',
      ex.status === 'AWAITING_SHIPPER' ? 'The shipper has not approved this fix yet.' : 'This problem is not open.',
    );
  const p = ex.proposal as unknown as Proposal | null;
  await db.tripException.update({ where: { id: ex.id }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
  await db.trip.update({
    where: { id: ex.tripId },
    data: {
      status: 'IN_TRANSIT',
      lastUpdateAt: new Date(),
      eta: d.newEta ?? (p?.newEta ? new Date(p.newEta) : undefined),
      truckNumber: d.truckNumber ?? undefined,
    },
  });
  return async (meta) => {
    await auditWith(meta)(
      by,
      'EXCEPTION_RESOLVED',
      { label: p?.label ?? null, truck: d.truckNumber },
      { tripId: ex.tripId },
    );
    const t = await prisma.trip.findUnique({
      where: { id: ex.tripId },
      select: { number: true, shipperId: true, eta: true },
    });
    await tellShipper(t?.shipperId, {
      kind: NOTICE.TRIP_RESUMED,
      tripId: ex.tripId,
      title: shortTitle(`${t?.number} back on the road${t?.eta ? `: ETA ${etaText(t.eta)}` : ''}`),
      body: d.truckNumber ? `Now on ${d.truckNumber}.` : undefined,
    });
  };
}

export const resolveException = (
  exceptionId: string,
  d: { newEta: Date | null; truckNumber: string | null },
  by?: string,
) => inTx((db) => resolveExceptionTx(db, exceptionId, d, by));
