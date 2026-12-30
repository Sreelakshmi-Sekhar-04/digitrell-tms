import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { storage } from '../../lib/storage';
import { HttpError, notFound } from '../../errors/http-error';
import { FILE_OWNER_DRIVER_EXPENSE } from '../../constants/carrier.constants';
import type { ExpenseType } from '../../constants/carrier.constants';
import { toNumber } from '../../utils/number.utils';
import { inr } from '../../utils/format.utils';
import { notifyCarrier, shortTitle } from '../notifications/notification.service';
import { NOTICE } from '../notifications/notification.kinds';
import { ensureSettlement, lockTrip, recalc, settledError } from '../carrier/execution/settlement.service';
import { ownTrip } from './driver.service';
import type { DriverCtx } from './driver.service';
import { advanceView, expenseView } from './driver.mapper';
import { saveFile } from './driver-file.service';

/** Expenses the driver adds, with a receipt photo. They wait for the carrier; only APPROVED ones count. Own rows only. */

const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;

/** One trip's account as the driver sees it: allowance, own advances, expenses and the balance. */
export async function tripAccount(d: DriverCtx, tripId: string) {
  const t = await ownTrip(d, tripId);
  const [s, expenses, advances] = await Promise.all([
    prisma.driverSettlement.findUnique({ where: { tripId_driverId: { tripId: t.id, driverId: d.driverId } } }),
    prisma.driverExpense.findMany({
      where: { tripId: t.id, driverId: d.driverId, carrierId: d.carrierId },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.driverAdvance.findMany({
      where: { tripId: t.id, driverId: d.driverId, carrierId: d.carrierId, status: 'PAID' },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  return {
    trip: { id: t.id, number: t.number },
    summary: {
      allowance: toNumber(s?.allowance) ?? 0,
      allowanceFixed: !!s?.allowanceFixedAt,
      advances: toNumber(s?.advanceTotal) ?? 0,
      approvedExpenses: toNumber(s?.expenseTotal) ?? 0,
      balance: toNumber(s?.balance) ?? 0,
      settled: s?.status === 'SETTLED',
    },
    advances: advances.map(advanceView),
    expenses: expenses.map((e) => expenseView(e, t.number)),
  };
}

/** All of this driver's expenses, newest first (the Expenses tab). */
export async function listExpenses(d: DriverCtx) {
  const rows = await prisma.driverExpense.findMany({
    where: { driverId: d.driverId, carrierId: d.carrierId },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const trips = await prisma.trip.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.tripId))] } },
    select: { id: true, number: true },
  });
  const no = new Map(trips.map((t) => [t.id, t.number]));
  const sum = (st: string) => rows.filter((r) => r.status === st).reduce((a, r) => a + toNumber(r.amount)!, 0);
  return {
    expenses: rows.map((r) => expenseView(r, no.get(r.tripId) ?? null)),
    pendingTotal: sum('PENDING'),
    approvedTotal: sum('APPROVED'),
  };
}

export async function addExpense(
  d: DriverCtx,
  tripId: string,
  input: { type: ExpenseType; amount: number; note: string | null },
  receipt: { file: Express.Multer.File; ext: string },
) {
  const t = await ownTrip(d, tripId);
  const key = await storage.save(receipt.file.buffer, receipt.ext);
  try {
    const e = await prisma.$transaction(async (tx) => {
      await lockTrip(tx, t.id);
      const s = await ensureSettlement(tx, d.carrierId, t.id, d.driverId);
      if (s.status === 'SETTLED') throw settledError();
      const row = await tx.driverExpense.create({
        data: {
          carrierId: d.carrierId,
          driverId: d.driverId,
          settlementId: s.id,
          tripId: t.id,
          type: input.type,
          amount: new Prisma.Decimal(input.amount),
          note: input.note,
          createdById: d.actorId,
          status: 'PENDING',
          source: 'DRIVER',
        },
      });
      const f = await saveFile(tx, {
        carrierId: d.carrierId,
        userId: d.actorId,
        ownerType: FILE_OWNER_DRIVER_EXPENSE,
        ownerId: row.id,
        docKey: 'receipt',
        file: receipt.file,
        key,
      });
      const withFile = await tx.driverExpense.update({ where: { id: row.id }, data: { receiptFileId: f.id } });
      await audit(d.actorId, 'DRIVER_EXPENSE_ADDED', { trip: t.number, type: input.type, amount: input.amount }, { tripId: t.id }, tx);
      return withFile;
    });
    await notifyCarrier(d.carrierId, {
      kind: NOTICE.DRIVER_EXPENSE_ADDED,
      tripId: t.id,
      title: shortTitle(`${t.number} ${first(d.name)}: expense ${inr(input.amount)} to approve`),
      body: `${input.type.toLowerCase()}${input.note ? `: ${input.note}` : ''}`,
    });
    return expenseView(e, t.number);
  } catch (err) {
    await storage.delete(key);
    throw err;
  }
}

/** The driver takes back an expense still waiting for the carrier. */
export async function withdrawExpense(d: DriverCtx, expenseId: string) {
  const found = await prisma.driverExpense.findFirst({ where: { id: expenseId, driverId: d.driverId, carrierId: d.carrierId } });
  if (!found) throw notFound('That expense was not found.');
  return prisma.$transaction(async (tx) => {
    await lockTrip(tx, found.tripId);
    const e = await tx.driverExpense.findUniqueOrThrow({ where: { id: found.id } });
    if (e.status !== 'PENDING')
      throw new HttpError(409, 'DECIDED', 'This expense has already been decided, so it cannot be withdrawn.');
    await tx.driverExpense.update({ where: { id: e.id }, data: { status: 'WITHDRAWN' } });
    await recalc(tx, e.settlementId);
    await audit(d.actorId, 'DRIVER_EXPENSE_WITHDRAWN', { amount: toNumber(e.amount), type: e.type }, { tripId: e.tripId }, tx);
    return { id: e.id, status: 'WITHDRAWN' };
  });
}
