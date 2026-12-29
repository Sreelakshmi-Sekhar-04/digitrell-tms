import { Prisma, type Invoice } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError, forbidden } from '../../errors/http-error';
import { toNumber } from '../../utils/number.utils';
import { inr } from '../../utils/format.utils';
import { DAY_MS, IST_TIME_ZONE } from '../../constants/time.constants';
import { audit } from '../../lib/audit';
import { getPolicy } from '../policies/policy.service';
import { DEFAULT_AUTONOMY, type Autonomy } from '../policies/policy.constants';
import { loadTrip, type TripFull } from '../tender/tender.service';
import { notifyCarrier, notifyShipper, shortTitle, tellShipper } from '../notifications/notification.service';
import { NOTICE } from '../notifications/notification.kinds';
import { TRACKING_EVENTS } from '../../constants/trip.constants';
import { issueLr } from '../documents/lr.service';
import { generate as generateEwb, recordManual } from '../eway/eway.service';
import { sendDeliveryCodeTx } from '../trips/delivery-code.service';
import { deliveryAfter } from '../trips/delivery-time';
import { DEFAULT_TRIP_DAYS } from '../carrier/fleet/fleet.constants';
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
    ewayBillNumber?: string | null;
    ewayValidUntil?: Date | null;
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
  await standInEwayBills(trip.id, trip.carrierId!, d);
  // The stand-in supplies its own LR number (no series needed); the real flow takes it from the carrier's series.
  await issueLr(trip.id, trip.carrierId!, 'documents-agent', { number: d.lrNumber });
}

/**
 * Stand-in only: a given e-way bill number is recorded as MANUAL on the first invoice (or on the trip when it has no
 * invoice); every other invoice that has all its data gets one through the mock provider. Failures are left to the LR gate.
 */
async function standInEwayBills(
  tripId: string,
  carrierId: string,
  d: { ewayBillNumber?: string | null; ewayValidUntil?: Date | null },
) {
  const who = { id: 'documents-agent', name: 'Documents agent' };
  const invoices = await prisma.goodsInvoice.findMany({ where: { tripId }, orderBy: { createdAt: 'asc' } });
  let first = true;
  if (d.ewayBillNumber) {
    const day = (d.ewayValidUntil ?? new Date(Date.now() + 3 * DAY_MS)).toISOString().slice(0, 10);
    await recordManual(
      tripId,
      carrierId,
      who,
      {
        number: d.ewayBillNumber,
        validUntil: new Date(`${day}T00:00:00.000Z`),
        invoiceId: invoices[0]?.id ?? null,
        reason: 'Recorded by the integration stand-in',
      },
      true,
    ).catch(() => undefined);
    first = false;
  }
  for (const inv of invoices.slice(first ? 0 : 1)) {
    const lane = await prisma.trip.findUnique({ where: { id: tripId }, select: { lane: { select: { distanceKm: true } } } });
    await generateEwb(tripId, inv.id, carrierId, who, { distanceKm: lane?.lane?.distanceKm ?? null, withVehicle: true }).catch(
      () => undefined,
    );
  }
}

/**
 * The delivery suggestion for a shipment being loaded: from its reporting time (or now when that has gone by) plus the
 * assigned carrier's own transit days (its quote, else its contract line), else the default. Never another carrier's.
 */
async function suggestAtLoading(db: Db, t: TripFull) {
  const pickup = t.reportingAt ?? t.pickupDate;
  const quote = t.quotes.find((q) => q.carrierId === t.carrierId);
  const line =
    quote?.transitDays == null && quote?.rateCardLineId
      ? await db.rateCardLine.findUnique({ where: { id: quote.rateCardLineId }, select: { transitDays: true } })
      : null;
  return deliveryAfter(new Date(Math.max(Date.now(), pickup?.getTime() ?? 0)), quote?.transitDays ?? line?.transitDays ?? DEFAULT_TRIP_DAYS);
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
    },
  });
  // A shipment booked before the shipper gave a delivery time: the suggestion is filled in at loading.
  // Written only while there is still none: a time the shipper saved meanwhile stays, and nothing is audited.
  const at = type === 'LOADED' && !trip.promisedEta ? await suggestAtLoading(db, trip) : null;
  const filled = at ? (await db.trip.updateMany({ where: { id: trip.id, promisedEta: null }, data: { promisedEta: at } })).count : 0;
  const suggested = filled ? at : null;
  const due = at && !filled ? (await db.trip.findUnique({ where: { id: trip.id }, select: { promisedEta: true } }))?.promisedEta : (trip.promisedEta ?? suggested);
  // At the drop the consignee gets the delivery code the driver needs to mark the shipment delivered.
  const code = type === 'REACHED_DROP' && !trip.deliveryCheckedAt ? await sendDeliveryCodeTx(db, trip, by) : null;
  return async (meta) => {
    await auditWith(meta)(by, `TRACK_${type}`, { location, eta }, { tripId: trip.id });
    if (suggested)
      await auditWith(meta)('system', 'DELIVERY_TIME_SUGGESTED', { expectedDeliveryAt: suggested.toISOString(), suggestedBy: 'system' }, { tripId: trip.id });
    const where = location ? ` at ${location}` : '';
    if (type === 'REACHED_PICKUP')
      await tellShipper(trip.shipperId, {
        kind: NOTICE.REACHED_PICKUP,
        tripId: trip.id,
        title: shortTitle(`${trip.number} truck reached pickup${where}`),
      });
    else if (type === 'LOADED')
      await tellShipper(trip.shipperId, {
        kind: NOTICE.IN_TRANSIT,
        tripId: trip.id,
        title: shortTitle(`${trip.number} loaded, in transit`),
        body: eta
          ? `ETA ${eta.toLocaleString('en-GB', { timeZone: IST_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' })}.`
          : due
            ? `Expected delivery ${due.toLocaleString('en-GB', { timeZone: IST_TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' })}.`
            : undefined,
      });
    else if (type === 'REACHED_DROP')
      await tellShipper(trip.shipperId, {
        kind: NOTICE.REACHED_DROP,
        tripId: trip.id,
        title: shortTitle(`${trip.number} truck reached drop${where}`),
      });
    await code?.(meta);
  };
}

export const trackingEvent = (
  tripId: string,
  type: (typeof TRACKING_EVENTS)[number],
  location: string | null,
  eta: Date | null,
  by?: string,
) => inTx((db) => trackingEventTx(db, tripId, type, location, eta, by));

/**
 * Delivered: units received in good order, damaged and missing, the driver's remarks and the consignee's own
 * remarks (from the delivery link). Callers check the delivery code or link first.
 */
export async function deliveredTx(
  db: Db,
  tripId: string,
  d: {
    goodQty: number;
    damagedQty: number;
    shortQty?: number;
    remarks: string | null;
    consigneeRemarks?: string | null;
  },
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
      shortQty: d.shortQty ?? 0,
      deliveryRemarks: d.remarks,
      consigneeRemarks: d.consigneeRemarks ?? null,
      lastUpdateAt: new Date(),
    },
  });
  return async (meta) => {
    await auditWith(meta)(
      by,
      'DELIVERED',
      {
        goodQty: d.goodQty,
        damagedQty: d.damagedQty,
        shortQty: d.shortQty ?? 0,
        remarks: d.remarks,
        consigneeRemarks: d.consigneeRemarks ?? null,
      },
      { tripId: trip.id },
    );
    await tellShipper(trip.shipperId, {
      kind: NOTICE.DELIVERED,
      tripId: trip.id,
      title: shortTitle(`${trip.number} delivered`),
      body: d.damagedQty > 0 ? `${d.goodQty} good, ${d.damagedQty} damaged.` : `${d.goodQty} received in good order.`,
    });
  };
}

export const delivered = (tripId: string, d: Parameters<typeof deliveredTx>[2], by?: string) =>
  inTx((db) => deliveredTx(db, tripId, d, by));

/**
 * Driver sends the signed-LR photo. The POD agent checks the QR matches the LR. A clean, matching
 * POD is accepted by rule; a POD with remarks, no QR match, or goods damaged or missing at delivery (or remarks
 * from the consignee) waits for the shipper's review (BRD §4.10).
 */
export async function podReceivedTx(
  db: Db,
  tripId: string,
  d: { qrMatched: boolean; remarks: string | null; photoUrl: string | null },
  by = 'pod-agent',
): Promise<After> {
  const trip = await loadTrip(tripId, undefined, db);
  if (trip.status !== 'DELIVERED') throw conflict('WRONG_STATE', 'A POD can only be added after delivery.');
  const lr = trip.documents.find((x) => x.kind === 'LR' && !x.isVoid);
  await db.document.create({
    data: { tripId: trip.id, kind: 'POD', number: lr?.number ?? null, fileUrl: d.photoUrl },
  });
  const clean =
    d.qrMatched && !d.remarks && (trip.damagedQty ?? 0) === 0 && (trip.shortQty ?? 0) === 0 && !trip.consigneeRemarks;
  if (clean)
    await db.trip.update({ where: { id: trip.id }, data: { status: 'POD_RECEIVED', podAcceptedAt: new Date() } });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(by, 'POD_RECEIVED', { qrMatched: d.qrMatched, remarks: d.remarks, clean }, { tripId: trip.id });
    await tellShipper(trip.shipperId, {
      kind: NOTICE.POD_UPLOADED,
      tripId: trip.id,
      title: shortTitle(`${trip.number} POD uploaded`),
      body: clean ? 'Accepted by rule.' : 'Needs your review.',
    });
    if (clean) {
      await audit('pod-agent', 'POD_ACCEPTED', { by: 'rule: clean POD, QR matched' }, { tripId: trip.id });
      await notifyCarrier(trip.carrierId, {
        kind: 'POD_ACCEPTED',
        tripId: trip.id,
        title: `POD accepted for ${trip.number}`,
        body: 'You can raise the invoice.',
      });
      await notifyShipper(trip.shipperId, {
        kind: 'POD_AUTO_ACCEPTED',
        tripId: trip.id,
        title: `POD accepted automatically for ${trip.number}`,
        body: "LR matched, no remarks or damage. Ready for the carrier's invoice.",
      });
    }
  };
}

export const podReceived= (tripId: string, d: Parameters<typeof podReceivedTx>[2], by?: string) =>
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
    const t = await prisma.trip.findUnique({ where: { id: claim.tripId }, select: { number: true, shipperId: true } });
    await tellShipper(t?.shipperId, {
      kind: accept ? NOTICE.CLAIM_ACCEPTED : NOTICE.CLAIM_DISPUTED,
      tripId: claim.tripId,
      title: shortTitle(`Claim ${claim.number} ${accept ? 'accepted' : 'disputed'} on ${t?.number}`),
      body: note ?? undefined,
    });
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
    await tellShipper(trip.shipperId, {
      kind: NOTICE.INVOICE_RECEIVED,
      tripId: trip.id,
      title: shortTitle(`${trip.number} invoice ${inv.number}: ${inr(total)}`),
      body: byRule ? 'Approved by rule.' : 'Waiting for your approval.',
    });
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

/** Shipper accepts a POD that needed review (remarks, damage, or no QR match). */
export async function acceptPodTx(db: Db, tripId: string, shipperId: string, actor: Actor): Promise<After> {
  const trip = await loadTrip(tripId, shipperId, db);
  if (trip.status !== 'DELIVERED') throw conflict('WRONG_STATE', 'There is no POD waiting for review.');
  if (!trip.documents.some((d) => d.kind === 'POD'))
    throw conflict('NO_POD', 'The driver has not sent the POD photo yet.');
  await db.trip.update({
    where: { id: trip.id },
    data: { status: 'POD_RECEIVED', podAcceptedAt: new Date(), podAcceptedById: actor.id },
  });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(
      actor.id,
      'POD_ACCEPTED',
      { claims: trip.claims.filter((c) => c.status === 'RAISED').length },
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
    // The carrier only saw the claim once the head approved it.
    if (claim.status !== 'AWAITING_HEAD') {
      const t = await prisma.trip.findUnique({
        where: { id: claim.tripId },
        select: { number: true, carrierId: true },
      });
      await notifyCarrier(t?.carrierId, {
        kind: NOTICE.CLAIM_WITHDRAWN,
        tripId: claim.tripId,
        title: shortTitle(`Claim ${claim.number} withdrawn on ${t?.number}`),
      });
    }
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
    await notifyCarrier(trip.carrierId, {
      kind: NOTICE.POD_HARD_COPY,
      tripId: trip.id,
      title: shortTitle(`${trip.number} original LR received`),
    });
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
