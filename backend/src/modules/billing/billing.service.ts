import { Prisma, type Invoice } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError, forbidden } from '../../errors/http-error';
import { toNumber } from '../../utils/number.utils';
import { inr } from '../../utils/format.utils';
import { DAY_MS } from '../../constants/time.constants';
import { audit } from '../../lib/audit';
import { getPolicy } from '../policies/policy.service';
import { DEFAULT_AUTONOMY, type Autonomy } from '../policies/policy.constants';
import { loadTrip, type TripFull } from '../tender/tender.service';
import { notifyCarrier, notifyConsignee, notifyDriver, notifyShipper } from '../notifications/notification.service';
import { IST_TIME_ZONE } from '../../constants/time.constants';
import { TRACKING_EVENTS } from '../../constants/trip.constants';
import { issueLr } from '../documents/lr.service';
import { ROLE_PERMISSIONS } from '../../constants/permission.constants';
import { auditWith, inTx, inTxValue, type After, type AuditMeta, type Db } from '../trips/trip.tx';

/*
 * Trip execution, POD, claims and billing for the shipper (BRD §4.8–4.11, §6 "POD and billing").
 * Carrier/driver steps arrive through integration points; the shipper's decisions are made here.
 * All money amounts are fixed rules, never AI.
 */

type Actor = { id: string; name: string; role?: string };
const conflict = (code: string, message: string) => new HttpError(409, code, message);

// ---------- POD rule ----------

export interface PodState {
  rule: string; // DIGITAL | HARD_COPY | BOTH
  photo: boolean;
  accepted: boolean;
  hardCopy: boolean;
  /** Carrier may invoice. DIGITAL/BOTH: accepted photo. HARD_COPY: original received. */
  readyToBill: boolean;
  /** Shipper may pay. HARD_COPY/BOTH need the original LR. */
  readyToPay: boolean;
}

export function podState(trip: TripFull, rule: string): PodState {
  const photo = trip.documents.some((d) => d.kind === 'POD' && !d.isVoid);
  const accepted = !!trip.podAcceptedAt;
  const hardCopy = !!trip.podHardCopyAt;
  const readyToBill = accepted && (rule === 'HARD_COPY' ? hardCopy : true);
  const readyToPay = readyToBill && (rule === 'DIGITAL' ? true : hardCopy);
  return { rule, photo, accepted, hardCopy, readyToBill, readyToPay };
}

export const currentInvoice = (trip: TripFull) => trip.invoices.find((i) => i.status !== 'REPLACED') ?? null;
export const acceptedClaims = (trip: TripFull) =>
  trip.claims.filter((c) => c.status === 'ACCEPTED').reduce((s, c) => s + toNumber(c.amount)!, 0);

export interface Check {
  label: string;
  ok: boolean;
  detail: string;
}

/** What the billing agent checks on every invoice before anyone pays it (BRD §4.11 step 4). */
export function invoiceChecks(trip: TripFull, inv: Invoice): Check[] {
  const awarded = toNumber(trip.awardedAmount) ?? 0;
  const freight = toNumber(inv.freight)!;
  const deduction = toNumber(inv.claimDeduction)!;
  const detention = toNumber(inv.detention)!;
  const expectedDeduction = acceptedClaims(trip);
  const pending = trip.claims.filter((c) => c.status === 'RAISED');
  const checks: Check[] = [
    {
      label: 'Freight',
      ok: freight === awarded,
      detail: freight === awarded ? 'Matches the award' : `${inr(freight)} billed, award was ${inr(awarded)}`,
    },
    {
      label: 'Detention',
      ok: detention === 0,
      detail: detention === 0 ? 'None billed' : `${inr(detention)} billed; no delay is logged on this shipment`,
    },
    {
      label: 'Claims',
      ok: deduction === expectedDeduction && pending.length === 0,
      detail: pending.length
        ? `${pending.map((c) => c.number).join(', ')} still waiting for the carrier`
        : deduction === expectedDeduction
          ? expectedDeduction
            ? `${inr(expectedDeduction)} deducted as agreed`
            : 'No claims'
          : `${inr(deduction)} deducted, agreed claims are ${inr(expectedDeduction)}`,
    },
    { label: 'POD', ok: !!trip.podAcceptedAt, detail: trip.podAcceptedAt ? 'Accepted' : 'Not accepted yet' },
  ];
  return checks;
}

// ---------- carrier / driver side (integration points) ----------

/** Integration stand-in: carrier confirms truck and driver, and the LR is issued through the carrier's LR service. Trip → Ready for pickup. */
export async function truckConfirmed(
  tripId: string,
  d: {
    truckNumber: string;
    driverName: string;
    driverPhone: string;
    lrNumber: string;
    ewayBillNumber: string;
    ewayValidUntil: Date;
  },
) {
  const trip = await loadTrip(tripId);
  if (trip.status !== 'AWARDED' && trip.status !== 'SOURCING_TRUCK')
    throw conflict('WRONG_STATE', 'Truck can only be confirmed after the award.');
  await prisma.trip.update({
    where: { id: trip.id },
    data: {
      status: 'TRUCK_CONFIRMED',
      truckNumber: d.truckNumber,
      driverName: d.driverName,
      driverPhone: d.driverPhone,
      lastUpdateAt: new Date(),
    },
  });
  await audit(
    `carrier:${trip.carrierId}`,
    'TRUCK_CONFIRMED',
    { truck: d.truckNumber, driver: d.driverName },
    { tripId: trip.id },
  );
  // The stand-in supplies its own LR number (no series needed); the real flow takes it from the carrier's series.
  await issueLr(trip.id, trip.carrierId!, 'documents-agent', { ewayBill: d.ewayBillNumber, number: d.lrNumber });
  await prisma.document.updateMany({
    where: { tripId: trip.id, kind: 'EWAY_BILL', number: d.ewayBillNumber },
    data: { validUntil: d.ewayValidUntil },
  });
}

/** Driver status buttons and location (BRD §4.8). LOADED moves the trip to In transit. */
export async function trackingEventTx(
  db: Db,
  tripId: string,
  type: (typeof TRACKING_EVENTS)[number],
  location: string | null,
  eta: Date | null,
  by = 'tracking-agent',
): Promise<After> {
  const trip = await loadTrip(tripId, undefined, db);
  const allowed = type === 'REACHED_PICKUP' || type === 'LOADED' ? ['READY_FOR_PICKUP'] : ['IN_TRANSIT'];
  if (!allowed.includes(trip.status))
    throw conflict(
      'WRONG_STATE',
      `“${type}” doesn't fit a shipment that is ${trip.status.toLowerCase().replace(/_/g, ' ')}.`,
    );
  await db.trip.update({
    where: { id: trip.id },
    data: {
      status: type === 'LOADED' ? 'IN_TRANSIT' : undefined,
      lastLocation: location ?? undefined,
      eta: eta ?? undefined,
      lastUpdateAt: new Date(),
      promisedEta: type === 'LOADED' && eta && !trip.promisedEta ? eta : undefined,
    },
  });
  return async (meta) => {
    await auditWith(meta)(by, `TRACK_${type}`, { location, eta }, { tripId: trip.id });
    // The receiving party hears when the goods leave and when the truck is at their gate.
    const etaText = eta
      ? ` Expected ${eta.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: IST_TIME_ZONE })}.`
      : '';
    if (type === 'LOADED')
      await notifyConsignee(trip.consigneeId, {
        kind: 'SHIPMENT_DISPATCHED',
        tripId: trip.id,
        title: `${trip.number} is on its way`,
        body: `Loaded and dispatched.${etaText}`,
      });
    if (type === 'REACHED_DROP')
      await notifyConsignee(trip.consigneeId, {
        kind: 'SHIPMENT_ARRIVING',
        tripId: trip.id,
        title: `${trip.number} has reached your location`,
        body: 'Please receive the goods and confirm receipt.',
      });
  };
}

export const trackingEvent = (
  tripId: string,
  type: (typeof TRACKING_EVENTS)[number],
  location: string | null,
  eta: Date | null,
  by?: string,
) => inTx((db) => trackingEventTx(db, tripId, type, location, eta, by));

/** Receiver confirms with the delivery code: quantities received in good order and damaged. */
export async function deliveredTx(
  db: Db,
  tripId: string,
  d: { goodQty: number; damagedQty: number; remarks: string | null },
  by = 'pod-agent',
): Promise<After> {
  const trip = await loadTrip(tripId, undefined, db);
  if (trip.status !== 'IN_TRANSIT') throw conflict('WRONG_STATE', 'Only a shipment in transit can be delivered.');
  await db.trip.update({
    where: { id: trip.id },
    data: {
      status: 'DELIVERED',
      deliveredAt: new Date(),
      goodQty: d.goodQty,
      damagedQty: d.damagedQty,
      deliveryRemarks: d.remarks,
      lastUpdateAt: new Date(),
    },
  });
  return async (meta) => {
    await auditWith(meta)(
      by,
      'DELIVERED',
      { goodQty: d.goodQty, damagedQty: d.damagedQty, remarks: d.remarks },
      { tripId: trip.id },
    );
    // Delivery by the driver / carrier is not the consignee's acceptance: ask them to confirm separately.
    await notifyConsignee(trip.consigneeId, {
      kind: 'RECEIPT_PENDING',
      tripId: trip.id,
      title: `${trip.number} marked delivered: please confirm receipt`,
      body: 'Confirm what you received, or report a shortage or damage.',
    });
  };
}

export const delivered = (tripId: string, d: Parameters<typeof deliveredTx>[2], by?: string) =>
  inTx((db) => deliveredTx(db, tripId, d, by));

/** POD documents that still count: not voided and not rejected (a rejected one may be followed by a new upload). */
const blocksNewPod = (d: { kind: string; isVoid: boolean; podStatus: string | null }) =>
  d.kind === 'POD' && !d.isVoid && d.podStatus !== 'REJECTED' && d.podStatus !== 'SUBMITTED';

/**
 * Carrier or driver sends the signed LR (one or more pages). The POD never accepts itself: it waits
 * (PENDING_VERIFICATION) until a shipper user with pod.verify approves or rejects it. The QR match and
 * remarks are kept in the audit for that person. `pageFileIds` are POD_PAGE files stored for this trip;
 * they move to this POD. The optional fields keep older callers (photo link only) working.
 */
export async function podReceivedTx(
  db: Db,
  tripId: string,
  d: {
    qrMatched: boolean;
    remarks: string | null;
    photoUrl: string | null;
    pageFileIds?: string[];
    uploadedById?: string | null;
  },
  by = 'pod-agent',
): Promise<After> {
  const trip = await loadTrip(tripId, undefined, db);
  if (trip.status !== 'DELIVERED') throw conflict('WRONG_STATE', 'A POD can only be added after delivery.');
  if (trip.documents.some(blocksNewPod))
    throw conflict('DUPLICATE', 'A POD is already waiting for verification or approved for this shipment.');
  const lr = trip.documents.find((x) => x.kind === 'LR' && !x.isVoid);
  const doc = await db.document.create({
    data: {
      tripId: trip.id,
      kind: 'POD',
      number: lr?.number ?? null,
      fileUrl: d.photoUrl,
      podStatus: 'PENDING_VERIFICATION',
      uploadedById: d.uploadedById ?? (by.includes('-agent') ? null : by),
      remarks: d.remarks,
    },
  });
  if (d.pageFileIds?.length)
    await db.fileUpload.updateMany({
      where: { id: { in: d.pageFileIds }, ownerType: 'POD_PAGE', ownerId: trip.id },
      data: { ownerId: doc.id },
    });
  return async (meta) => {
    await auditWith(meta)(
      by,
      'POD_RECEIVED',
      { qrMatched: d.qrMatched, remarks: d.remarks, pages: d.pageFileIds?.length ?? 0, documentId: doc.id },
      { tripId: trip.id },
    );
    await notifyShipper(trip.shipperId, {
      kind: 'POD_PENDING',
      tripId: trip.id,
      title: `POD waiting for verification: ${trip.number}`,
      body: d.qrMatched
        ? 'The LR number matches. Check the pages and approve or reject.'
        : 'Check the pages and approve or reject.',
    });
  };
}

export const podReceived = (tripId: string, d: Parameters<typeof podReceivedTx>[2], by?: string) =>
  inTx((db) => podReceivedTx(db, tripId, d, by));

/** Carrier accepts or disputes a claim. */
export async function claimResponseTx(
  db: Db,
  claimId: string,
  accept: boolean,
  note: string | null,
  by = 'carrier',
): Promise<After> {
  const claim = await db.claim.findUnique({ where: { id: claimId } });
  if (!claim) throw new HttpError(404, 'NOT_FOUND', 'No such claim.');
  if (claim.status !== 'RAISED') throw conflict('DECIDED', 'This claim has already been answered or withdrawn.');
  await db.claim.update({
    where: { id: claim.id },
    data: { status: accept ? 'ACCEPTED' : 'DISPUTED', carrierNote: note, respondedAt: new Date() },
  });
  return async (meta) => {
    await auditWith(meta)(
      by,
      accept ? 'CLAIM_ACCEPTED' : 'CLAIM_DISPUTED',
      { claim: claim.number, amount: toNumber(claim.amount), note },
      { tripId: claim.tripId },
    );
  };
}

export const claimResponse = (claimId: string, accept: boolean, note: string | null, by?: string) =>
  inTx((db) => claimResponseTx(db, claimId, accept, note, by));

/**
 * Carrier raises an invoice. Refused until the shipper's POD rule allows billing (BRD §6). The billing
 * agent checks it; within the payment limit and with Billing allowed to act, a clean invoice is
 * approved by rule, otherwise it goes to the approvals inbox.
 */
export async function invoiceRaisedTx(
  db: Db,
  tripId: string,
  d: { number: string; freight: number; detention: number; claimDeduction: number; dueDate: Date | null },
  by?: string,
): Promise<After> {
  const trip = await loadTrip(tripId, undefined, db);
  if (!['POD_RECEIVED', 'INVOICED'].includes(trip.status))
    throw conflict('WRONG_STATE', 'Invoices come after the POD.');
  const policy = await getPolicy(trip.shipperId);
  const pod = podState(trip, policy.podRule);
  if (!pod.readyToBill)
    throw conflict('POD_RULE', 'The shipper needs the original LR before this shipment can be invoiced.');
  const open = currentInvoice(trip);
  if (open && open.status !== 'QUERIED')
    throw conflict('DUPLICATE', `Invoice ${open.number} is already ${open.status.toLowerCase()}.`);

  const total = Math.round((d.freight + d.detention - d.claimDeduction) * 100) / 100;
  if (open) await db.invoice.update({ where: { id: open.id }, data: { status: 'REPLACED' } });
  const inv = await db.invoice.create({
    data: {
      number: d.number,
      tripId: trip.id,
      carrierId: trip.carrierId!,
      freight: new Prisma.Decimal(d.freight),
      detention: new Prisma.Decimal(d.detention),
      claimDeduction: new Prisma.Decimal(d.claimDeduction),
      total: new Prisma.Decimal(total),
      dueDate: d.dueDate ?? new Date(Date.now() + 15 * DAY_MS),
    },
  });
  await db.trip.update({ where: { id: trip.id }, data: { status: 'INVOICED' } });

  const fresh = await loadTrip(trip.id, undefined, db);
  const checks = invoiceChecks(fresh, inv);
  const autonomy = { ...DEFAULT_AUTONOMY, ...(policy.autonomy as Partial<Autonomy>) };
  const threshold = toNumber(policy.paymentApprovalAbove)!;
  const byRule = autonomy.billing === 2 && total <= threshold && checks.every((c) => c.ok);
  if (byRule) await db.invoice.update({ where: { id: inv.id }, data: { status: 'APPROVED', approvedAt: new Date() } });
  else
    await db.approval.create({
      data: { tripId: trip.id, companyId: trip.shipperId, kind: 'PAYMENT', payload: { invoiceId: inv.id } },
    });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(
      by ?? `carrier:${trip.carrierId}`,
      'INVOICE_RECEIVED',
      { invoice: inv.number, total },
      { tripId: trip.id },
    );
    if (!byRule) return;
    await audit(
      'billing-agent',
      'INVOICE_APPROVED',
      { invoice: inv.number, total, by: `rule: within ${inr(threshold)} and all checks passed` },
      { tripId: trip.id },
    );
    await notifyCarrier(trip.carrierId, {
      kind: 'INVOICE_APPROVED',
      tripId: trip.id,
      title: `Invoice ${inv.number} approved for ${trip.number} (${inr(total)})`,
    });
  };
}

export const invoiceRaised = (tripId: string, d: Parameters<typeof invoiceRaisedTx>[2], by?: string) =>
  inTx((db) => invoiceRaisedTx(db, tripId, d, by));

// ---------- shipper side ----------

async function assertLimit(db: Db, actor: Actor, amount: number, what: string) {
  const u = await db.user.findUniqueOrThrow({ where: { id: actor.id } });
  const limit = toNumber(u.approvalLimit);
  if (limit == null) throw forbidden(`Your role can't ${what}. Your accounts team or logistics head will get it.`);
  if (amount > limit) throw forbidden(`${inr(amount)} is above your approval limit of ${inr(limit)}.`);
}

/** The POD a shipper user can decide on: the newest one waiting for verification (older rows without a status count). */
export async function pendingPod(db: Db, tripId: string) {
  const pod = await db.document.findFirst({
    where: { tripId, kind: 'POD', isVoid: false, OR: [{ podStatus: 'PENDING_VERIFICATION' }, { podStatus: null }] },
    orderBy: { createdAt: 'desc' },
  });
  if (!pod) throw conflict('NO_POD', 'There is no POD waiting for verification.');
  return pod;
}

function assertCanVerify(actor: Actor, what: string) {
  if (!actor.role || !ROLE_PERMISSIONS[actor.role]?.includes('pod.verify'))
    throw forbidden(`Only the logistics head or an approver can ${what} a POD.`);
}

/** Shipper approves the POD waiting for verification (permission pod.verify). The trip moves to POD received. */
export async function acceptPodTx(db: Db, tripId: string, shipperId: string, actor: Actor): Promise<After> {
  assertCanVerify(actor, 'approve');
  const trip = await loadTrip(tripId, shipperId, db);
  if (trip.status !== 'DELIVERED') throw conflict('WRONG_STATE', 'There is no POD waiting for review.');
  const pod = await pendingPod(db, trip.id);
  await db.document.update({
    where: { id: pod.id },
    data: { podStatus: 'APPROVED', verifiedById: actor.id, verifiedAt: new Date(), rejectReason: null },
  });
  await db.trip.update({
    where: { id: trip.id },
    data: { status: 'POD_RECEIVED', podAcceptedAt: new Date(), podAcceptedById: actor.id },
  });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(
      actor.id,
      'POD_ACCEPTED',
      { documentId: pod.id, claims: trip.claims.filter((c) => c.status === 'RAISED').length },
      { tripId: trip.id },
    );
    await notifyCarrier(trip.carrierId, {
      kind: 'POD_ACCEPTED',
      tripId: trip.id,
      title: `POD accepted for ${trip.number}`,
      body: 'You can raise the invoice.',
    });
  };
}

/** Shipper rejects the POD with a reason. The shipment stays Delivered; the carrier and driver upload a new POD. */
export async function rejectPodTx(
  db: Db,
  tripId: string,
  shipperId: string,
  actor: Actor,
  reason: string,
): Promise<After> {
  assertCanVerify(actor, 'reject');
  const trip = await loadTrip(tripId, shipperId, db);
  if (trip.status !== 'DELIVERED') throw conflict('WRONG_STATE', 'There is no POD waiting for review.');
  const pod = await pendingPod(db, trip.id);
  await db.document.update({
    where: { id: pod.id },
    data: { podStatus: 'REJECTED', verifiedById: actor.id, verifiedAt: new Date(), rejectReason: reason },
  });
  return async (meta) => {
    await auditWith(meta)(actor.id, 'POD_REJECTED', { documentId: pod.id }, { tripId: trip.id, reason });
    const n = {
      kind: 'POD_REJECTED',
      tripId: trip.id,
      title: `POD rejected for ${trip.number}`,
      body: `${reason}. Upload the POD again.`,
    };
    await notifyCarrier(trip.carrierId, n);
    await notifyDriver(trip.driverId, n);
  };
}

export const rejectPod = (tripId: string, shipperId: string, actor: Actor, reason: string) =>
  inTx((db) => rejectPodTx(db, tripId, shipperId, actor, reason));

export const acceptPod = (tripId: string, shipperId: string, actor: Actor) =>
  inTx((db) => acceptPodTx(db, tripId, shipperId, actor));

type ClaimInput = { kind: string; qty: number; unitValue: number; description: string };

/** The stage rule for raising a claim; checked on its own when a claim is only being prepared (no number is drawn). */
export function assertClaimStage(trip: TripFull) {
  if (!['DELIVERED', 'POD_RECEIVED'].includes(trip.status))
    throw conflict('WRONG_STATE', 'Claims are raised after delivery and before the invoice.');
}

export async function raiseClaimTx(db: Db, tripId: string, shipperId: string, actor: Actor, d: ClaimInput) {
  const trip = await loadTrip(tripId, shipperId, db);
  assertClaimStage(trip);
  const amount = Math.round(d.qty * d.unitValue * 100) / 100;
  const claim = await db.claim.create({
    data: {
      tripId: trip.id,
      kind: d.kind,
      qty: d.qty,
      unitValue: new Prisma.Decimal(d.unitValue),
      amount: new Prisma.Decimal(amount),
      description: d.description,
      raisedById: actor.id,
      // Every claim goes straight to the carrier (no Head – Logistics approval step).
      status: 'RAISED',
    },
  });
  if (claim.status === 'AWAITING_HEAD') {
    await db.approval.create({
      data: { tripId: trip.id, companyId: shipperId, kind: 'CLAIM', payload: { claimId: claim.id } },
    });
  }
  return {
    claim,
    after: async (meta?: AuditMeta) => {
      const audit = auditWith(meta);
      // The carrier's timeline shows CLAIM_RAISED, so a claim held for the Head only appears there once released.
      if (claim.status === 'RAISED') {
        await audit(actor.id, 'CLAIM_RAISED', { claim: claim.number, amount, qty: d.qty }, { tripId: trip.id });
        await notifyCarrier(trip.carrierId, {
          kind: 'CLAIM_RAISED',
          tripId: trip.id,
          title: `Claim ${claim.number} raised on ${trip.number}: ${inr(amount)}`,
          body: 'Accept or dispute it before invoicing.',
        });
      }
      if (claim.status === 'AWAITING_HEAD')
        await audit(actor.id, 'CLAIM_HEAD_APPROVAL', { claim: claim.number, amount }, { tripId: trip.id });
    },
  };
}

export async function raiseClaim(tripId: string, shipperId: string, actor: Actor, d: ClaimInput) {
  return (await inTxValue((db) => raiseClaimTx(db, tripId, shipperId, actor, d))).claim;
}

/** Head – Logistics decides a claim raised by someone else: approved claims go to the carrier, others stay with the shipper. */
export async function decideClaimByHeadTx(
  db: Db,
  approvalId: string,
  shipperId: string,
  actor: Actor,
  approve: boolean,
  reason: string | null,
): Promise<After> {
  if (actor.role !== 'LOGISTICS_HEAD')
    throw forbidden('Only the Head – Logistics can approve a claim before it goes to the carrier.');
  const a = await db.approval.findFirst({ where: { id: approvalId, companyId: shipperId, kind: 'CLAIM' } });
  const claimId = (a?.payload as { claimId?: string } | null)?.claimId;
  const claim = claimId ? await db.claim.findFirst({ where: { id: claimId, trip: { shipperId } } }) : null;
  if (!a || !claim) throw new HttpError(404, 'NOT_FOUND', 'That claim no longer exists.');
  if (a.status !== 'PENDING' || claim.status !== 'AWAITING_HEAD')
    throw conflict('DECIDED', 'This claim has already been decided or withdrawn.');
  const amount = toNumber(claim.amount)!;
  await db.claim.update({ where: { id: claim.id }, data: { status: approve ? 'RAISED' : 'HEAD_REJECTED' } });
  await db.approval.update({
    where: { id: a.id },
    data: { status: approve ? 'APPROVED' : 'REJECTED', approverId: actor.id, reason, decidedAt: new Date() },
  });
  return async (meta) => {
    const audit = auditWith(meta);
    if (approve) {
      await audit(actor.id, 'CLAIM_HEAD_APPROVED', { claim: claim.number, amount }, { tripId: claim.tripId });
      await audit(
        claim.raisedById,
        'CLAIM_RAISED',
        { claim: claim.number, amount, qty: claim.qty },
        { tripId: claim.tripId },
      );
      const ct = await prisma.trip.findUnique({
        where: { id: claim.tripId },
        select: { number: true, carrierId: true },
      });
      await notifyCarrier(ct?.carrierId, {
        kind: 'CLAIM_RAISED',
        tripId: claim.tripId,
        title: `Claim ${claim.number} raised on ${ct?.number}: ${inr(amount)}`,
        body: 'Accept or dispute it before invoicing.',
      });
    } else {
      await audit(actor.id, 'CLAIM_HEAD_REJECTED', { claim: claim.number, amount, reason }, { tripId: claim.tripId });
    }
  };
}

export const decideClaimByHead = (
  approvalId: string,
  shipperId: string,
  actor: Actor,
  approve: boolean,
  reason: string | null,
) => inTx((db) => decideClaimByHeadTx(db, approvalId, shipperId, actor, approve, reason));

export async function withdrawClaimTx(db: Db, claimId: string, shipperId: string, actor: Actor): Promise<After> {
  const claim = await db.claim.findFirst({ where: { id: claimId, trip: { shipperId } } });
  if (!claim) throw new HttpError(404, 'NOT_FOUND', 'That claim no longer exists.');
  if (!['RAISED', 'DISPUTED', 'AWAITING_HEAD'].includes(claim.status))
    throw conflict('DECIDED', 'An accepted claim stays on the invoice.');
  await db.claim.update({ where: { id: claim.id }, data: { status: 'WITHDRAWN' } });
  if (claim.status === 'AWAITING_HEAD') {
    await db.approval.updateMany({
      where: {
        kind: 'CLAIM',
        status: 'PENDING',
        tripId: claim.tripId,
        payload: { path: ['claimId'], equals: claim.id },
      },
      data: { status: 'REJECTED', reason: 'Withdrawn by the raiser', decidedAt: new Date() },
    });
  }
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(actor.id, 'CLAIM_WITHDRAWN', { claim: claim.number }, { tripId: claim.tripId });
  };
}

export const withdrawClaim = (claimId: string, shipperId: string, actor: Actor) =>
  inTx((db) => withdrawClaimTx(db, claimId, shipperId, actor));

export async function markHardCopyTx(db: Db, tripId: string, shipperId: string, actor: Actor): Promise<After> {
  const trip = await loadTrip(tripId, shipperId, db);
  if (!trip.podAcceptedAt) throw conflict('WRONG_STATE', 'Accept the POD photo first.');
  if (trip.podHardCopyAt) throw conflict('DUPLICATE', 'The hard copy is already marked as received.');
  await db.trip.update({ where: { id: trip.id }, data: { podHardCopyAt: new Date() } });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(actor.id, 'POD_HARD_COPY_RECEIVED', {}, { tripId: trip.id });
  };
}

export const markHardCopy = (tripId: string, shipperId: string, actor: Actor) =>
  inTx((db) => markHardCopyTx(db, tripId, shipperId, actor));

/**
 * Moves an invoice from the status the caller saw to the next one in a single conditional update, so two callers
 * at once (screen and chat, or two tabs) cannot both decide it: the second finds nothing to move and gets a 409.
 */
async function moveInvoice(db: Db, id: string, from: string, data: Prisma.InvoiceUpdateManyMutationInput) {
  const r = await db.invoice.updateMany({ where: { id, status: from }, data });
  if (r.count !== 1)
    throw conflict('WRONG_STATE', 'This invoice was just changed by someone else. Reload and check it.');
}

export async function approveInvoiceTx(db: Db, tripId: string, shipperId: string, actor: Actor): Promise<After> {
  const trip = await loadTrip(tripId, shipperId, db);
  const inv = currentInvoice(trip);
  if (!inv || inv.status !== 'RECEIVED') throw conflict('WRONG_STATE', 'There is no invoice waiting for approval.');
  const total = toNumber(inv.total)!;
  await assertLimit(db, actor, total, 'approve payments');
  const now = new Date();
  await moveInvoice(db, inv.id, 'RECEIVED', { status: 'APPROVED', approvedById: actor.id, approvedAt: now });
  await db.approval.updateMany({
    where: { tripId: trip.id, kind: 'PAYMENT', status: 'PENDING' },
    data: { status: 'APPROVED', approverId: actor.id, decidedAt: now },
  });
  const failed = invoiceChecks(trip, inv)
    .filter((c) => !c.ok)
    .map((c) => c.label);
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(
      actor.id,
      'INVOICE_APPROVED',
      { invoice: inv.number, total, overriddenChecks: failed },
      { tripId: trip.id },
    );
    await notifyCarrier(trip.carrierId, {
      kind: 'INVOICE_APPROVED',
      tripId: trip.id,
      title: `Invoice ${inv.number} approved for ${trip.number} (${inr(total)})`,
    });
  };
}

export const approveInvoice = (tripId: string, shipperId: string, actor: Actor) =>
  inTx((db) => approveInvoiceTx(db, tripId, shipperId, actor));

export async function queryInvoiceTx(
  db: Db,
  tripId: string,
  shipperId: string,
  actor: Actor,
  reason: string,
): Promise<After> {
  const trip = await loadTrip(tripId, shipperId, db);
  const inv = currentInvoice(trip);
  if (!inv || !['RECEIVED', 'APPROVED'].includes(inv.status))
    throw conflict('WRONG_STATE', 'There is no open invoice to query.');
  await moveInvoice(db, inv.id, inv.status, { status: 'QUERIED', queryReason: reason });
  await db.approval.updateMany({
    where: { tripId: trip.id, kind: 'PAYMENT', status: 'PENDING' },
    data: { status: 'REJECTED', approverId: actor.id, reason, decidedAt: new Date() },
  });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(actor.id, 'INVOICE_QUERIED', { invoice: inv.number }, { tripId: trip.id, reason });
    await notifyCarrier(trip.carrierId, {
      kind: 'INVOICE_QUERIED',
      tripId: trip.id,
      title: `Invoice ${inv.number} queried on ${trip.number}`,
      body: reason,
    });
  };
}

export const queryInvoice = (tripId: string, shipperId: string, actor: Actor, reason: string) =>
  inTx((db) => queryInvoiceTx(db, tripId, shipperId, actor, reason));

/**
 * Records the payment (Release 1: the shipper pays by UPI or bank transfer and records the reference
 * here; a real payment link is an open question, plan §7.7). Closes the trip.
 */
export async function payInvoiceTx(
  db: Db,
  tripId: string,
  shipperId: string,
  actor: Actor,
  mode: string,
  reference: string,
): Promise<After> {
  const trip = await loadTrip(tripId, shipperId, db);
  const inv = currentInvoice(trip);
  if (!inv || inv.status !== 'APPROVED') throw conflict('WRONG_STATE', 'Approve the invoice before paying it.');
  const policy = await getPolicy(shipperId);
  if (!podState(trip, policy.podRule).readyToPay)
    throw conflict(
      'POD_RULE',
      'Your POD rule needs the original LR before payment. Mark the hard copy as received first.',
    );
  const total = toNumber(inv.total)!;
  await assertLimit(db, actor, total, 'record payments');
  const now = new Date();
  await moveInvoice(db, inv.id, 'APPROVED', { status: 'PAID', paidAt: now, paymentMode: mode, paymentRef: reference });
  await db.trip.update({ where: { id: trip.id }, data: { status: 'CLOSED', closedAt: now } });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(actor.id, 'INVOICE_PAID', { invoice: inv.number, total, mode, reference }, { tripId: trip.id });
    await notifyCarrier(trip.carrierId, {
      kind: 'INVOICE_PAID',
      tripId: trip.id,
      title: `Invoice ${inv.number} paid for ${trip.number} (${inr(total)})`,
      body: `${mode}, ref ${reference}`,
    });
    await audit('coordinator', 'TRIP_CLOSED', {}, { tripId: trip.id });
  };
}

export const payInvoice = (tripId: string, shipperId: string, actor: Actor, mode: string, reference: string) =>
  inTx((db) => payInvoiceTx(db, tripId, shipperId, actor, mode, reference));
