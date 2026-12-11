import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { HttpError, badRequest, forbidden, notFound } from '../../../errors/http-error';
import {
  ADVANCE_APPROVER_ROLES,
  ADVANCE_GIVER_ROLES,
  ADVANCE_TRIP_STATUSES,
  APPROVAL_KIND_DRIVER_ADVANCE,
} from '../../../constants/carrier.constants';
import type { AdvanceMode, AdvancePurpose } from '../../../constants/carrier.constants';
import { toNumber } from '../../../utils/number.utils';
import { inr } from '../../../utils/format.utils';
import type { Actor } from '../../../types/auth.types';
import { acceptedClaims, currentInvoice } from '../../billing/billing.service';
import { loadTrip } from '../../tender/tender.service';
import { getCarrierPolicy } from '../setup/policy.service';

/**
 * Driver advances (carrier only; the shipper never sees any of it). Fixed rules, never AI:
 * - cap = awarded amount x maxAdvancePct; committed = advances (pending + paid) less paid reversals.
 * - approval is needed when the trip's pending + paid advances, including this one, pass advanceApprovalAbove,
 *   unless the maker is the owner. Approve and reject belong to the owner or accounts, never the maker.
 * - every check and write runs in one transaction holding a row lock on the Trip, so two people cannot
 *   both squeeze under the cap.
 * Advance money is NOT a trip cost: margin = invoice - expenses (see money()).
 */

const round2 = (n: number) => Math.round(n * 100) / 100;
const has = (by: Actor, roles: readonly string[]) => by.roles.some((r) => roles.includes(r));
const wrongState = (m: string) => new HttpError(409, 'WRONG_STATE', m);

type Tx = Prisma.TransactionClient;

export interface GiveInput {
  amount: number;
  purpose: AdvancePurpose;
  mode: AdvanceMode;
  reference: string | null;
  note: string | null;
}

/** Row lock on the trip: the second caller waits here until the first commits, then sees its advance. */
async function lockTrip(tx: Tx, tripId: string) {
  await tx.$queryRaw`SELECT id FROM "Trip" WHERE id = ${tripId} FOR UPDATE`;
}

/** Sums over the trip's advance rows (inside the lock when `tx` is given). */
async function totals(db: Tx | typeof prisma, tripId: string, exceptId?: string) {
  const rows = await db.driverAdvance.findMany({
    where: { tripId, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { kind: true, status: true, amount: true },
  });
  let paid = 0;
  let pending = 0;
  let reversed = 0;
  for (const r of rows) {
    const a = toNumber(r.amount)!;
    if (r.kind === 'ADVANCE' && r.status === 'PAID') paid += a;
    else if (r.kind === 'ADVANCE' && r.status === 'PENDING_APPROVAL') pending += a;
    else if (r.kind === 'REVERSAL' && r.status === 'PAID') reversed += a;
  }
  return {
    paid: round2(paid - reversed),
    pending: round2(pending),
    grossAdvanced: round2(paid + pending),
    committed: round2(paid + pending - reversed),
  };
}

const capOf = (awarded: number, pct: number) => round2((awarded * pct) / 100);

/** Why an advance cannot be given on this trip right now (null = it can). */
function cannotGive(
  t: { status: string; driverId: string | null; awardedAmount: Prisma.Decimal | null },
  settled: boolean,
): string | null {
  if (t.awardedAmount == null) return 'This shipment has no agreed amount yet, so there is no cap for an advance.';
  if (!t.driverId) return 'Assign a truck and driver first.';
  if (!(ADVANCE_TRIP_STATUSES as readonly string[]).includes(t.status))
    return 'Advances can be given from truck confirmed until the shipment is invoiced.';
  if (settled) return 'This trip is already settled with the driver.';
  return null;
}

async function isSettled(db: Tx | typeof prisma, tripId: string, driverId: string | null) {
  if (!driverId) return false;
  const s = await db.driverSettlement.findUnique({ where: { tripId_driverId: { tripId, driverId } } });
  return s?.status === 'SETTLED';
}

async function ownTripRow(db: Tx | typeof prisma, tripId: string, carrierId: string) {
  const t = await db.trip.findFirst({ where: { id: tripId, carrierId } });
  if (!t) throw notFound('That shipment no longer exists, or it is not assigned to your company.');
  return t;
}

async function names(ids: (string | null)[]) {
  const list = [...new Set(ids.filter((i): i is string => !!i))];
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

/** The "Trip money" block of the load page. */
export async function money(tripId: string, carrierId: string, by: Actor) {
  const t = await loadTrip(tripId);
  if (t.carrierId !== carrierId)
    throw notFound('That shipment no longer exists, or it is not assigned to your company.');
  const [policy, rows, driver] = await Promise.all([
    getCarrierPolicy(carrierId),
    prisma.driverAdvance.findMany({ where: { tripId: t.id }, orderBy: { createdAt: 'desc' } }),
    t.driverId ? prisma.driver.findUnique({ where: { id: t.driverId } }) : Promise.resolve(null),
  ]);
  const settlement = t.driverId
    ? await prisma.driverSettlement.findUnique({ where: { tripId_driverId: { tripId: t.id, driverId: t.driverId } } })
    : null;
  const inv = currentInvoice(t);
  const awarded = toNumber(t.awardedAmount);
  const freight = inv ? (toNumber(inv.freight) ?? 0) : (awarded ?? 0);
  const detention = inv ? (toNumber(inv.detention) ?? 0) : 0;
  const claimDeduction = inv ? (toNumber(inv.claimDeduction) ?? 0) : round2(acceptedClaims(t));
  const invoiceAmount = round2(freight + detention - claimDeduction);
  const sums = await totals(prisma, t.id);
  const cap = awarded != null ? capOf(awarded, toNumber(policy.maxAdvancePct) ?? 60) : 0;
  const available = Math.max(0, round2(cap - sums.committed));
  const settled = settlement?.status === 'SETTLED';
  const reason = !has(by, ADVANCE_GIVER_ROLES) ? 'Your role cannot give advances.' : cannotGive(t, settled);
  const reversedIds = new Set(rows.filter((r) => r.kind === 'REVERSAL' && r.reversesId).map((r) => r.reversesId));
  const who = await names(rows.flatMap((r) => [r.createdById, r.approvedById]));
  const isOwner = by.roles.includes('OWNER');
  const expenses = settlement ? toNumber(settlement.expenseTotal) : null;
  const ownerBypass = isOwner;
  return {
    freight,
    detention,
    claimDeduction,
    invoiceAmount,
    advanceCap: cap,
    advancePct: toNumber(policy.maxAdvancePct),
    advancesPaid: sums.paid,
    advancesPending: sums.pending,
    available,
    expenses,
    driverBalance: settlement ? toNumber(settlement.balance) : null,
    margin: expenses != null ? round2(invoiceAmount - expenses) : null,
    approvalAbove: toNumber(policy.advanceApprovalAbove),
    /** Pending + paid advances before a new one; the form adds the amount to decide whether approval is needed. */
    approvalBase: sums.grossAdvanced,
    ownerBypass,
    advances: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      amount: toNumber(r.amount),
      purpose: r.purpose,
      mode: r.mode,
      upiIdUsed: r.upiIdUsed,
      reference: r.reference,
      note: r.note,
      status: r.status,
      createdBy: who.get(r.createdById) ?? null,
      approvedBy: r.approvedById ? (who.get(r.approvedById) ?? null) : null,
      paidAt: r.paidAt,
      createdAt: r.createdAt,
      reversesId: r.reversesId,
      cancelReason: r.cancelReason,
      rejectReason: r.rejectReason,
      canCancel:
        r.kind === 'ADVANCE' && r.status === 'PENDING_APPROVAL' && (r.createdById === by.id || isOwner) && !settled,
      canReverse:
        r.kind === 'ADVANCE' &&
        r.status === 'PAID' &&
        !reversedIds.has(r.id) &&
        has(by, ADVANCE_APPROVER_ROLES) &&
        !settled,
    })),
    driver: driver
      ? {
          id: driver.id,
          name: driver.name,
          upiId: driver.upiId,
          upiVerified: !!driver.upiId && !!driver.upiVerifiedAt && !driver.pendingUpiId,
        }
      : null,
    canGive: !reason,
    reasonCannotGive: reason,
  };
}

/** Give an advance to the assigned driver. Returns whether it is waiting for approval. */
export async function giveAdvance(tripId: string, carrierId: string, by: Actor, input: GiveInput) {
  if (!has(by, ADVANCE_GIVER_ROLES)) throw forbidden('Your role cannot give advances.');
  const policy = await getCarrierPolicy(carrierId);
  const limit = toNumber(policy.advanceApprovalAbove) ?? 0;
  const pct = toNumber(policy.maxAdvancePct) ?? 60;
  return prisma.$transaction(async (tx) => {
    await lockTrip(tx, tripId);
    const t = await ownTripRow(tx, tripId, carrierId);
    const problem = cannotGive(t, await isSettled(tx, t.id, t.driverId));
    if (problem) throw wrongState(problem);
    const driver = await tx.driver.findFirst({ where: { id: t.driverId!, carrierId } });
    if (!driver) throw wrongState('Assign a truck and driver first.');

    let upiIdUsed: string | null = null;
    if (input.mode === 'UPI') {
      if (!driver.upiId || !driver.upiVerifiedAt || driver.pendingUpiId)
        throw badRequest('The driver has no verified UPI ID. Use cash, or verify it in Fleet.', {
          mode: 'The driver has no verified UPI ID. Use cash, or verify it in Fleet.',
        });
      if (!input.reference)
        throw badRequest('Enter the UPI reference (UTR) of the payment.', {
          reference: 'Enter the UPI reference (UTR) of the payment.',
        });
      upiIdUsed = driver.upiId;
    }

    const cap = capOf(toNumber(t.awardedAmount)!, pct);
    const sums = await totals(tx, t.id);
    const room = round2(cap - sums.committed);
    if (input.amount > room)
      throw new HttpError(
        409,
        'ADVANCE_CAP',
        `The most you can still advance on this shipment is ${inr(Math.max(0, room))} (cap ${inr(cap)} at ${pct}% of the agreed amount).`,
        { amount: `At most ${inr(Math.max(0, room))} is available.` },
      );

    const needsApproval = !by.roles.includes('OWNER') && round2(sums.grossAdvanced + input.amount) > limit;
    const row = await tx.driverAdvance.create({
      data: {
        carrierId,
        tripId: t.id,
        driverId: driver.id,
        kind: 'ADVANCE',
        amount: new Prisma.Decimal(input.amount),
        purpose: input.purpose,
        mode: input.mode,
        upiIdUsed,
        reference: input.reference,
        note: input.note,
        status: needsApproval ? 'PENDING_APPROVAL' : 'PAID',
        paidAt: needsApproval ? null : new Date(),
        createdById: by.id,
      },
    });
    const summary = {
      trip: t.number,
      driver: driver.name,
      amount: input.amount,
      purpose: input.purpose,
      mode: input.mode,
    };
    if (needsApproval) {
      const a = await tx.approval.create({
        data: {
          companyId: carrierId,
          tripId: t.id,
          kind: APPROVAL_KIND_DRIVER_ADVANCE,
          payload: { advanceId: row.id, amount: input.amount, requestedById: by.id, requestedByName: by.name },
        },
      });
      await tx.driverAdvance.update({ where: { id: row.id }, data: { approvalId: a.id } });
      await audit(by.id, 'DRIVER_ADVANCE_REQUESTED', { ...summary, limit }, { tripId: t.id }, tx);
    } else {
      await audit(by.id, 'DRIVER_ADVANCE_GIVEN', summary, { tripId: t.id }, tx);
    }
    return { advance: { id: row.id, status: row.status, amount: input.amount }, approvalRequired: needsApproval };
  });
}

/** Maker (or the owner) withdraws an advance still waiting for approval. */
export async function cancelAdvance(advanceId: string, carrierId: string, by: Actor, reason: string) {
  return prisma.$transaction(async (tx) => {
    const found = await tx.driverAdvance.findFirst({ where: { id: advanceId, carrierId } });
    if (!found) throw notFound('That advance no longer exists.');
    await lockTrip(tx, found.tripId);
    const a = await tx.driverAdvance.findUniqueOrThrow({ where: { id: advanceId } });
    if (a.kind !== 'ADVANCE' || a.status !== 'PENDING_APPROVAL')
      throw new HttpError(
        409,
        'DECIDED',
        'Only an advance waiting for approval can be cancelled. Refresh to see the latest.',
      );
    if (a.createdById !== by.id && !by.roles.includes('OWNER'))
      throw forbidden('Only the person who gave this advance, or the owner, can cancel it.');
    await tx.driverAdvance.update({
      where: { id: a.id },
      data: { status: 'CANCELLED', cancelledById: by.id, cancelReason: reason },
    });
    if (a.approvalId)
      await tx.approval.update({
        where: { id: a.approvalId },
        data: { status: 'REJECTED', approverId: by.id, reason: `Cancelled: ${reason}`, decidedAt: new Date() },
      });
    const t = await tx.trip.findUniqueOrThrow({ where: { id: a.tripId }, select: { number: true } });
    await audit(
      by.id,
      'DRIVER_ADVANCE_CANCELLED',
      { trip: t.number, amount: toNumber(a.amount) },
      { tripId: a.tripId, reason },
      tx,
    );
    return { id: a.id, status: 'CANCELLED' };
  });
}

/** Owner or accounts undo a paid advance with a reversal row (full amount, one per advance). The original stays. */
export async function reverseAdvance(
  advanceId: string,
  carrierId: string,
  by: Actor,
  input: { reason: string; mode: 'UPI' | 'CASH'; reference: string | null },
) {
  if (!has(by, ADVANCE_APPROVER_ROLES)) throw forbidden('Only the owner or accounts can reverse an advance.');
  return prisma.$transaction(async (tx) => {
    const found = await tx.driverAdvance.findFirst({ where: { id: advanceId, carrierId } });
    if (!found) throw notFound('That advance no longer exists.');
    await lockTrip(tx, found.tripId);
    const a = await tx.driverAdvance.findUniqueOrThrow({ where: { id: advanceId } });
    if (a.kind !== 'ADVANCE' || a.status !== 'PAID') throw wrongState('Only a paid advance can be reversed.');
    if (await tx.driverAdvance.findFirst({ where: { reversesId: a.id }, select: { id: true } }))
      throw new HttpError(409, 'ALREADY_REVERSED', 'This advance has already been reversed.');
    if (await isSettled(tx, a.tripId, a.driverId)) throw wrongState('This trip is already settled with the driver.');
    const rev = await tx.driverAdvance.create({
      data: {
        carrierId,
        tripId: a.tripId,
        driverId: a.driverId,
        kind: 'REVERSAL',
        reversesId: a.id,
        amount: a.amount,
        purpose: a.purpose,
        mode: input.mode,
        reference: input.reference,
        note: input.reason,
        status: 'PAID',
        paidAt: new Date(),
        createdById: by.id,
        approvedById: by.id,
      },
    });
    const t = await tx.trip.findUniqueOrThrow({ where: { id: a.tripId }, select: { number: true } });
    await audit(
      by.id,
      'DRIVER_ADVANCE_REVERSED',
      { trip: t.number, amount: toNumber(a.amount), mode: input.mode },
      { tripId: a.tripId, reason: input.reason },
      tx,
    );
    return { id: rev.id, status: rev.status };
  });
}

/** Owner or accounts decide an advance waiting in the approvals inbox. Never the person who gave it. */
export async function decideAdvanceApproval(
  approvalId: string,
  carrierId: string,
  by: Actor,
  approve: boolean,
  reason: string | null,
) {
  if (!has(by, ADVANCE_APPROVER_ROLES)) throw forbidden('Only the owner or accounts can decide advance approvals.');
  if (!approve && !reason)
    throw badRequest('Say why, so the sender knows.', { reason: 'Say why you are rejecting it.' });
  const policy = await getCarrierPolicy(carrierId);
  return prisma.$transaction(async (tx) => {
    const ap = await tx.approval.findFirst({
      where: { id: approvalId, companyId: carrierId, kind: APPROVAL_KIND_DRIVER_ADVANCE },
    });
    if (!ap || !ap.tripId) throw notFound('That approval no longer exists.');
    await lockTrip(tx, ap.tripId);
    const a = await tx.driverAdvance.findFirst({ where: { approvalId: ap.id, carrierId } });
    const fresh = await tx.approval.findUniqueOrThrow({ where: { id: ap.id } });
    if (!a || fresh.status !== 'PENDING' || a.status !== 'PENDING_APPROVAL')
      throw new HttpError(409, 'DECIDED', 'This approval has already been decided. Refresh to see the latest.');
    if (a.createdById === by.id) throw forbidden('You gave this advance, so someone else must approve it.');
    const trip = await tx.trip.findUniqueOrThrow({ where: { id: a.tripId } });
    const now = new Date();
    if (!approve) {
      await tx.driverAdvance.update({ where: { id: a.id }, data: { status: 'REJECTED', rejectReason: reason } });
      await tx.approval.update({
        where: { id: ap.id },
        data: { status: 'REJECTED', approverId: by.id, reason, decidedAt: now },
      });
      await audit(
        by.id,
        'DRIVER_ADVANCE_REJECTED',
        { trip: trip.number, amount: toNumber(a.amount) },
        { tripId: trip.id, reason: reason! },
        tx,
      );
      return { paid: false };
    }
    if (await isSettled(tx, trip.id, a.driverId)) throw wrongState('This trip is already settled with the driver.');
    // Re-check the cap with everything else on the trip: other advances may have landed since this one was asked for.
    const cap = capOf(toNumber(trip.awardedAmount) ?? 0, toNumber(policy.maxAdvancePct) ?? 60);
    const sums = await totals(tx, trip.id, a.id);
    const amount = toNumber(a.amount)!;
    if (amount > round2(cap - sums.committed))
      throw new HttpError(
        409,
        'ADVANCE_CAP',
        `Other advances have used the cap since this was requested. Only ${inr(Math.max(0, round2(cap - sums.committed)))} is left on this shipment. Reject it and ask for a smaller one.`,
      );
    await tx.driverAdvance.update({ where: { id: a.id }, data: { status: 'PAID', approvedById: by.id, paidAt: now } });
    await tx.approval.update({
      where: { id: ap.id },
      data: { status: 'APPROVED', approverId: by.id, decidedAt: now },
    });
    await audit(by.id, 'DRIVER_ADVANCE_APPROVED', { trip: trip.number, amount }, { tripId: trip.id }, tx);
    return { paid: true };
  });
}

/** Approvals inbox rows for advances (owner or accounts), same shape as the invoice rows plus advance fields. */
export async function pendingAdvanceApprovals(carrierId: string, by: Actor) {
  if (!has(by, ADVANCE_APPROVER_ROLES)) return [];
  const rows = await prisma.driverAdvance.findMany({
    where: { carrierId, kind: 'ADVANCE', status: 'PENDING_APPROVAL', approvalId: { not: null } },
    orderBy: { createdAt: 'asc' },
  });
  if (!rows.length) return [];
  const [trips, drivers, who, policy] = await Promise.all([
    prisma.trip.findMany({ where: { id: { in: rows.map((r) => r.tripId) } }, select: { id: true, number: true } }),
    prisma.driver.findMany({ where: { id: { in: rows.map((r) => r.driverId) } }, select: { id: true, name: true } }),
    names(rows.map((r) => r.createdById)),
    getCarrierPolicy(carrierId),
  ]);
  const tripNo = new Map(trips.map((t) => [t.id, t.number]));
  const driverName = new Map(drivers.map((d) => [d.id, d.name]));
  return rows.map((r) => {
    const amount = toNumber(r.amount)!;
    const maker = who.get(r.createdById) ?? 'your team';
    return {
      id: r.approvalId!,
      kind: 'DRIVER_ADVANCE' as const,
      kindLabel: 'Driver advance',
      tripId: r.tripId,
      ref: tripNo.get(r.tripId) ?? '',
      summary: `Advance of ${inr(amount)} to ${driverName.get(r.driverId) ?? 'the driver'} for ${r.purpose.toLowerCase()} (${r.mode === 'UPI' ? 'UPI' : 'cash'})`,
      reason: `Given by ${maker}. Advances on this shipment pass your limit of ${inr(toNumber(policy.advanceApprovalAbove) ?? 0)}.`,
      amount,
      createdAt: r.createdAt.toISOString(),
      driverName: driverName.get(r.driverId) ?? '',
      purpose: r.purpose,
      mode: r.mode,
      madeBy: maker,
      ownRequest: r.createdById === by.id,
    };
  });
}

// ---------- Settlement: service stubs only (screens and routes come later) ----------

/** The driver's account for a trip (draft or settled). Stub: returns the row or null. */
export async function getSettlement(tripId: string, carrierId: string) {
  const t = await ownTripRow(prisma, tripId, carrierId);
  if (!t.driverId) return null;
  return prisma.driverSettlement.findUnique({
    where: { tripId_driverId: { tripId: t.id, driverId: t.driverId } },
    include: { expenses: true },
  });
}

/** Stub: add an expense to the draft settlement. Settlement stays possible after the trip is CLOSED. */
export async function addExpense(): Promise<never> {
  throw new HttpError(501, 'NOT_BUILT', 'Driver expenses are not built yet.');
}

/** Stub: remove an expense from the draft settlement. */
export async function deleteExpense(): Promise<never> {
  throw new HttpError(501, 'NOT_BUILT', 'Driver expenses are not built yet.');
}

/** Stub: close the account (balance = advances - expenses; OWNER or ACCOUNTS only). */
export async function settle(): Promise<never> {
  throw new HttpError(501, 'NOT_BUILT', 'Driver settlement is not built yet.');
}
