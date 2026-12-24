import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { HttpError, badRequest, forbidden, notFound } from '../../../errors/http-error';
import { EXPENSE_ADDER_ROLES, EXPENSE_APPROVER_ROLES } from '../../../constants/carrier.constants';
import type { ExpenseType } from '../../../constants/carrier.constants';
import { toNumber } from '../../../utils/number.utils';
import { inr } from '../../../utils/format.utils';
import type { Actor } from '../../../types/auth.types';
import { notifyDriver, shortTitle } from '../../notifications/notification.service';
import { NOTICE } from '../../notifications/notification.kinds';

/**
 * The driver's account for one trip (DriverSettlement). Fixed rules, never AI:
 * balance = advances paid (less reversals) - approved expenses - the trip allowance.
 * Positive: the driver returns money. Negative: the carrier pays the driver.
 * Only APPROVED expenses count. The allowance is copied from Driver.tripAllowance once, when the trip is delivered.
 * Nothing is added or decided after the settlement is SETTLED.
 */

type Db = Prisma.TransactionClient | typeof prisma;
const round2 = (n: number) => Math.round(n * 100) / 100;
const has = (by: Actor, roles: readonly string[]) => by.roles.some((r) => roles.includes(r));
export const settledError = () => new HttpError(409, 'SETTLED', 'This trip is already settled with the driver.');

/** Row lock on the trip: money changes for one trip run one at a time. */
export async function lockTrip(tx: Prisma.TransactionClient, tripId: string) {
  await tx.$queryRaw`SELECT id FROM "Trip" WHERE id = ${tripId} FOR UPDATE`;
}

/** The settlement row for a trip and driver, created on first use. */
export async function ensureSettlement(db: Db, carrierId: string, tripId: string, driverId: string) {
  return db.driverSettlement.upsert({
    where: { tripId_driverId: { tripId, driverId } },
    create: { carrierId, tripId, driverId },
    update: {},
  });
}

export const directionOf = (balance: number) => (balance > 0 ? 'DRIVER_RETURNS' : balance < 0 ? 'CARRIER_PAYS' : 'NIL');

/** Recomputes advances, expenses, balance and direction from the rows. Call inside the trip lock. */
export async function recalc(db: Prisma.TransactionClient, settlementId: string) {
  const s = await db.driverSettlement.findUniqueOrThrow({ where: { id: settlementId } });
  if (s.status === 'SETTLED') return s;
  const [adv, exp] = await Promise.all([
    db.driverAdvance.findMany({
      where: { tripId: s.tripId, driverId: s.driverId, status: 'PAID' },
      select: { kind: true, amount: true },
    }),
    db.driverExpense.aggregate({ where: { settlementId: s.id, status: 'APPROVED' }, _sum: { amount: true } }),
  ]);
  let advances = 0;
  for (const a of adv) advances += (a.kind === 'REVERSAL' ? -1 : 1) * toNumber(a.amount)!;
  const expenses = toNumber(exp._sum.amount) ?? 0;
  const balance = round2(advances - expenses - (toNumber(s.allowance) ?? 0));
  return db.driverSettlement.update({
    where: { id: s.id },
    data: {
      advanceTotal: new Prisma.Decimal(round2(advances)),
      expenseTotal: new Prisma.Decimal(round2(expenses)),
      balance: new Prisma.Decimal(balance),
      direction: directionOf(balance),
    },
  });
}

/** Ensure + recalc in one call (used after any advance or expense change on the trip). */
export async function refresh(tx: Prisma.TransactionClient, carrierId: string, tripId: string, driverId: string) {
  const s = await ensureSettlement(tx, carrierId, tripId, driverId);
  return recalc(tx, s.id);
}

/** At delivery, inside the delivered transaction: copy the driver's allowance onto the settlement, once. */
export async function fixAllowance(tx: Prisma.TransactionClient, tripId: string) {
  const t = await tx.trip.findUnique({ where: { id: tripId }, select: { carrierId: true, driverId: true } });
  if (!t?.carrierId || !t.driverId) return;
  await lockTrip(tx, tripId);
  const s = await ensureSettlement(tx, t.carrierId, tripId, t.driverId);
  if (s.allowanceFixedAt || s.status === 'SETTLED') return;
  const d = await tx.driver.findUnique({ where: { id: t.driverId }, select: { tripAllowance: true } });
  await tx.driverSettlement.update({
    where: { id: s.id },
    data: { allowance: d?.tripAllowance ?? new Prisma.Decimal(0), allowanceFixedAt: new Date() },
  });
  await recalc(tx, s.id);
}

async function ownTrip(db: Db, tripId: string, carrierId: string) {
  const t = await db.trip.findFirst({ where: { id: tripId, carrierId } });
  if (!t) throw notFound('That shipment no longer exists, or it is not assigned to your company.');
  return t;
}

/** The account of the trip's driver (draft or settled), with every expense. Null before a driver is assigned. */
export async function getSettlement(tripId: string, carrierId: string) {
  const t = await ownTrip(prisma, tripId, carrierId);
  if (!t.driverId) return null;
  const s = await prisma.driverSettlement.findUnique({
    where: { tripId_driverId: { tripId: t.id, driverId: t.driverId } },
    include: { expenses: { orderBy: { createdAt: 'asc' } } },
  });
  if (!s) return null;
  return {
    id: s.id,
    status: s.status,
    direction: s.direction,
    allowance: toNumber(s.allowance),
    allowanceFixed: !!s.allowanceFixedAt,
    advanceTotal: toNumber(s.advanceTotal),
    expenseTotal: toNumber(s.expenseTotal),
    balance: toNumber(s.balance),
    balanceMode: s.balanceMode,
    balanceRef: s.balanceRef,
    settledAt: s.settledAt,
    note: s.note,
    expenses: s.expenses.map((e) => ({
      id: e.id,
      type: e.type,
      amount: toNumber(e.amount),
      note: e.note,
      status: e.status,
      source: e.source,
      hasReceipt: !!e.receiptFileId,
      rejectReason: e.rejectReason,
      createdAt: e.createdAt,
    })),
  };
}

export interface ExpenseInput {
  type: ExpenseType;
  amount: number;
  note: string | null;
}

/** A carrier user adds an expense for the driver's trip: approved at once, marked as the carrier's. */
export async function addExpense(tripId: string, carrierId: string, by: Actor, input: ExpenseInput) {
  if (!has(by, EXPENSE_ADDER_ROLES)) throw forbidden('Your role cannot add driver expenses.');
  const approver = has(by, EXPENSE_APPROVER_ROLES);
  return prisma.$transaction(async (tx) => {
    await lockTrip(tx, tripId);
    const t = await ownTrip(tx, tripId, carrierId);
    if (!t.driverId) throw new HttpError(409, 'WRONG_STATE', 'Assign a truck and driver first.');
    const s = await ensureSettlement(tx, carrierId, t.id, t.driverId);
    if (s.status === 'SETTLED') throw settledError();
    const e = await tx.driverExpense.create({
      data: {
        carrierId,
        driverId: t.driverId,
        settlementId: s.id,
        tripId: t.id,
        type: input.type,
        amount: new Prisma.Decimal(input.amount),
        note: input.note,
        createdById: by.id,
        // Approved at once only when the adder may approve; otherwise a different approver decides it.
        status: approver ? 'APPROVED' : 'PENDING',
        source: 'CARRIER',
        ...(approver ? { decidedById: by.id, decidedAt: new Date() } : {}),
      },
    });
    await recalc(tx, s.id);
    await audit(by.id, 'SETTLEMENT_EXPENSE_ADDED', { trip: t.number, type: input.type, amount: input.amount }, { tripId: t.id }, tx);
    return { id: e.id, status: e.status };
  });
}

/**
 * Takes an expense off the account. The row stays for the audit trail. The person who added a carrier expense may
 * withdraw it while it waits; anything else (a driver's expense, or one already approved) needs the owner or accounts
 * and a reason, and the driver is told.
 */
export async function deleteExpense(expenseId: string, carrierId: string, by: Actor, reason: string | null) {
  if (!has(by, EXPENSE_ADDER_ROLES)) throw forbidden('Your role cannot remove driver expenses.');
  const out = await prisma.$transaction(async (tx) => {
    const found = await tx.driverExpense.findFirst({ where: { id: expenseId, carrierId } });
    if (!found) throw notFound('That expense no longer exists.');
    await lockTrip(tx, found.tripId);
    const e = await tx.driverExpense.findUniqueOrThrow({ where: { id: expenseId } });
    const s = await tx.driverSettlement.findUniqueOrThrow({ where: { id: e.settlementId } });
    if (s.status === 'SETTLED') throw settledError();
    if (e.status === 'WITHDRAWN') return null;
    const own = e.source === 'CARRIER' && e.status === 'PENDING' && e.createdById === by.id;
    if (!own) {
      if (!has(by, EXPENSE_APPROVER_ROLES)) throw forbidden('Only the owner or accounts can remove this expense.');
      if (!reason) throw badRequest('Say why, so the driver knows.', { reason: 'Say why you are removing it.' });
    }
    await tx.driverExpense.update({
      where: { id: e.id },
      data: { status: 'WITHDRAWN', decidedById: by.id, decidedAt: new Date(), rejectReason: reason },
    });
    await recalc(tx, s.id);
    const t = await tx.trip.findUniqueOrThrow({ where: { id: e.tripId }, select: { number: true } });
    await audit(by.id, 'SETTLEMENT_EXPENSE_DELETED', { type: e.type, amount: toNumber(e.amount), source: e.source }, { tripId: e.tripId, reason: reason ?? undefined }, tx);
    return { driverId: e.driverId, tripId: e.tripId, number: t.number, amount: toNumber(e.amount)!, notify: !own };
  });
  if (out?.notify)
    await notifyDriver(out.driverId, {
      kind: NOTICE.DRIVER_EXPENSE_DECIDED,
      tripId: out.tripId,
      title: shortTitle(`${out.number} expense ${inr(out.amount)} removed`),
      body: reason ?? undefined,
    });
  return { id: expenseId };
}

/** Owner or accounts correct the trip pay while the account is open. A reason is required and audited. */
export async function overrideAllowance(tripId: string, carrierId: string, by: Actor, amount: number, reason: string) {
  if (!has(by, EXPENSE_APPROVER_ROLES)) throw forbidden('Only the owner or accounts can change the trip pay.');
  return prisma.$transaction(async (tx) => {
    await lockTrip(tx, tripId);
    const t = await ownTrip(tx, tripId, carrierId);
    if (!t.driverId) throw new HttpError(409, 'WRONG_STATE', 'Assign a truck and driver first.');
    const s = await ensureSettlement(tx, carrierId, t.id, t.driverId);
    if (s.status === 'SETTLED') throw settledError();
    await tx.driverSettlement.update({
      where: { id: s.id },
      data: { allowance: new Prisma.Decimal(amount), allowanceFixedAt: s.allowanceFixedAt ?? new Date() },
    });
    const r = await recalc(tx, s.id);
    await audit(
      by.id,
      'SETTLEMENT_ALLOWANCE_OVERRIDDEN',
      { trip: t.number, from: toNumber(s.allowance), to: amount },
      { tripId: t.id, reason },
      tx,
    );
    return { allowance: amount, balance: toNumber(r.balance) };
  });
}

export interface SettleInput {
  mode: 'UPI' | 'CASH' | null;
  reference: string | null;
  note: string | null;
}

/** Owner or accounts close the account after delivery. The balance is paid or collected outside DigitRell. */
export async function settle(tripId: string, carrierId: string, by: Actor, input: SettleInput) {
  if (!has(by, EXPENSE_APPROVER_ROLES)) throw forbidden('Only the owner or accounts can settle with the driver.');
  const result = await prisma.$transaction(async (tx) => {
    await lockTrip(tx, tripId);
    const t = await ownTrip(tx, tripId, carrierId);
    if (!t.driverId) throw new HttpError(409, 'WRONG_STATE', 'Assign a truck and driver first.');
    const s = await ensureSettlement(tx, carrierId, t.id, t.driverId);
    if (s.status === 'SETTLED') throw settledError();
    if (!s.allowanceFixedAt) throw new HttpError(409, 'WRONG_STATE', 'The trip is not delivered yet, so the driver pay is not fixed.');
    const pending = await tx.driverExpense.count({ where: { settlementId: s.id, status: 'PENDING' } });
    if (pending) throw new HttpError(409, 'PENDING_EXPENSES', `Decide the ${pending} expense(s) waiting for approval first.`);
    const fresh = await recalc(tx, s.id);
    const balance = toNumber(fresh.balance)!;
    if (balance !== 0 && !input.mode) throw badRequest('Say how the balance was paid.', { mode: 'Choose UPI or cash.' });
    if (balance !== 0 && input.mode === 'UPI') {
      const d = await tx.driver.findUniqueOrThrow({ where: { id: t.driverId } });
      if (!d.upiId || !d.upiVerifiedAt || d.pendingUpiId)
        throw badRequest('The driver has no verified UPI ID. Use cash, or verify it in Fleet.', {
          mode: 'The driver has no verified UPI ID. Use cash, or verify it in Fleet.',
        });
    }
    await tx.driverSettlement.update({
      where: { id: s.id },
      data: {
        status: 'SETTLED',
        direction: directionOf(balance),
        balanceMode: balance === 0 ? null : input.mode,
        balanceRef: input.reference,
        note: input.note,
        settledById: by.id,
        settledAt: new Date(),
      },
    });
    await audit(by.id, 'SETTLEMENT_SETTLED', { trip: t.number, balance, mode: input.mode }, { tripId: t.id }, tx);
    return { driverId: t.driverId, number: t.number, tripId: t.id, balance };
  });
  const text =
    result.balance < 0 ? `You are paid ${inr(-result.balance)}` : result.balance > 0 ? `Please return ${inr(result.balance)}` : 'Nothing is due';
  await notifyDriver(result.driverId, {
    kind: NOTICE.DRIVER_SETTLED,
    tripId: result.tripId,
    title: shortTitle(`${result.number} settled: ${text}`),
  });
  return { settled: true, balance: result.balance };
}
