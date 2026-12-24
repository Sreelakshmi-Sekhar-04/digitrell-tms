import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { HttpError, badRequest, forbidden, notFound } from '../../../errors/http-error';
import { EXPENSE_APPROVER_ROLES } from '../../../constants/carrier.constants';
import { toNumber } from '../../../utils/number.utils';
import { inr } from '../../../utils/format.utils';
import type { Actor } from '../../../types/auth.types';
import { notifyDriver, shortTitle } from '../../notifications/notification.service';
import { NOTICE } from '../../notifications/notification.kinds';
import { lockTrip, recalc, settledError } from './settlement.service';

/** Carrier side of the expenses a driver adds: the list, and the owner or accounts approving or rejecting. */

const FILTERS = ['PENDING', 'APPROVED', 'REJECTED'] as const;

/** Expenses of this carrier's drivers, oldest first when waiting. Receipt is fetched from its own route. */
export async function listDriverExpenses(carrierId: string, status: string | undefined) {
  const st = (FILTERS as readonly string[]).includes(status ?? '') ? status! : 'PENDING';
  const rows = await prisma.driverExpense.findMany({
    where: { carrierId, status: st },
    orderBy: { createdAt: st === 'PENDING' ? 'asc' : 'desc' },
    take: 200,
  });
  const [drivers, trips] = await Promise.all([
    prisma.driver.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.driverId))] } }, select: { id: true, name: true } }),
    prisma.trip.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tripId))] } }, select: { id: true, number: true } }),
  ]);
  const dn = new Map(drivers.map((d) => [d.id, d.name]));
  const tn = new Map(trips.map((t) => [t.id, t.number]));
  return {
    expenses: rows.map((r) => ({
      id: r.id,
      driverId: r.driverId,
      driverName: dn.get(r.driverId) ?? '',
      tripId: r.tripId,
      tripNumber: tn.get(r.tripId) ?? '',
      type: r.type,
      amount: toNumber(r.amount),
      note: r.note,
      source: r.source,
      status: r.status,
      hasReceipt: !!r.receiptFileId,
      receiptUrl: r.receiptFileId ? `/carrier/driver-expenses/${r.id}/receipt` : null,
      rejectReason: r.rejectReason,
      createdAt: r.createdAt,
      decidedAt: r.decidedAt,
    })),
  };
}

export async function decideExpense(expenseId: string, carrierId: string, by: Actor, approve: boolean, reason: string | null) {
  if (!by.roles.some((r) => (EXPENSE_APPROVER_ROLES as readonly string[]).includes(r)))
    throw forbidden('Only the owner or accounts can decide driver expenses.');
  if (!approve && !reason) throw badRequest('Say why, so the driver knows.', { reason: 'Say why you are rejecting it.' });
  const out = await prisma.$transaction(async (tx) => {
    const found = await tx.driverExpense.findFirst({ where: { id: expenseId, carrierId } });
    if (!found) throw notFound('That expense no longer exists.');
    await lockTrip(tx, found.tripId);
    const e = await tx.driverExpense.findUniqueOrThrow({ where: { id: found.id } });
    if (e.status !== 'PENDING')
      throw new HttpError(409, 'DECIDED', 'This expense has already been decided or withdrawn. Refresh to see the latest.');
    if (e.createdById === by.id) throw forbidden('You added this expense, so someone else must decide it.');
    const s = await tx.driverSettlement.findUniqueOrThrow({ where: { id: e.settlementId } });
    if (s.status === 'SETTLED') throw settledError();
    await tx.driverExpense.update({
      where: { id: e.id },
      data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: by.id, decidedAt: new Date(), rejectReason: approve ? null : reason },
    });
    await recalc(tx, s.id);
    const t = await tx.trip.findUniqueOrThrow({ where: { id: e.tripId }, select: { number: true } });
    const amount = toNumber(e.amount)!;
    await audit(
      by.id,
      approve ? 'DRIVER_EXPENSE_APPROVED' : 'DRIVER_EXPENSE_REJECTED',
      { trip: t.number, type: e.type, amount },
      { tripId: e.tripId, reason: reason ?? undefined },
      tx,
    );
    return { driverId: e.driverId, tripId: e.tripId, number: t.number, amount, type: e.type };
  });
  await notifyDriver(out.driverId, {
    kind: NOTICE.DRIVER_EXPENSE_DECIDED,
    tripId: out.tripId,
    title: shortTitle(`${out.number} expense ${inr(out.amount)} ${approve ? 'approved' : 'rejected'}`),
    body: approve ? undefined : (reason ?? undefined),
  });
  return { id: expenseId, status: approve ? 'APPROVED' : 'REJECTED' };
}
