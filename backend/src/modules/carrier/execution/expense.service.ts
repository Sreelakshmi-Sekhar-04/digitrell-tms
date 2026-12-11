import type { DriverExpense } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { storage } from '../../../lib/storage';
import type { Response } from 'express';
import { HttpError, badRequest, notFound } from '../../../errors/http-error';
import type { Actor } from '../../../types/auth.types';
import { toNumber } from '../../../utils/number.utils';
import { EXPENSE_TYPES } from '../../../constants/lr.constants';
import { notifyCarrier, notifyDriver } from '../../notifications/notification.service';
import { POD_FILE_TYPES } from '../../documents/pod-photo.service';

/**
 * Driver trip expenses (diesel, toll, loading ...). Money the driver spends on the road; never part of the freight,
 * the invoice or the shipper's view. The driver submits (SUBMITTED, source DRIVER); the carrier desk can add one
 * (APPROVED at once, source CARRIER); the owner or accounts approve or reject (reason required). Only APPROVED
 * expenses count in DriverSettlement.expenseTotal.
 */

export type ExpenseInput = {
  type: (typeof EXPENSE_TYPES)[number];
  amount: number;
  expenseDate: Date;
  remarks: string | null;
};
export type Receipt = { data: Buffer; ext: string; mimeType: string; fileName: string };

export function readReceipt(file: Express.Multer.File | undefined): Receipt | undefined {
  if (!file) return undefined;
  const ext = POD_FILE_TYPES[file.mimetype];
  if (!ext) throw new HttpError(400, 'FILE_TYPE', 'Upload a JPG, PNG, WebP or PDF receipt.');
  return { data: file.buffer, ext, mimeType: file.mimetype, fileName: file.originalname };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The driver's settlement for the trip (draft), created when the first expense arrives. */
async function settlementFor(tripId: string, carrierId: string, driverId: string) {
  return prisma.driverSettlement.upsert({
    where: { tripId_driverId: { tripId, driverId } },
    create: { carrierId, tripId, driverId },
    update: {},
  });
}

/** expenseTotal = APPROVED expenses only. */
async function recompute(settlementId: string) {
  const rows = await prisma.driverExpense.findMany({
    where: { settlementId, status: 'APPROVED' },
    select: { amount: true },
  });
  const total = round2(rows.reduce((a, r) => a + (toNumber(r.amount) ?? 0), 0));
  await prisma.driverSettlement.update({ where: { id: settlementId }, data: { expenseTotal: total } });
}

async function ownTrip(tripId: string, carrierId: string) {
  const t = await prisma.trip.findFirst({ where: { id: tripId, carrierId } });
  if (!t) throw notFound('That shipment no longer exists, or it is not assigned to your company.');
  return t;
}

function mayAdd(t: { status: string; driverId: string | null }) {
  if (!t.driverId) throw new HttpError(409, 'WRONG_STATE', 'Assign a truck and driver first.');
  if (t.status === 'CANCELLED' || t.status === 'AWARDED')
    throw new HttpError(409, 'WRONG_STATE', 'Expenses cannot be added on this shipment.');
}

const view = (e: DriverExpense, names: Map<string, string>) => ({
  id: e.id,
  type: e.type,
  amount: toNumber(e.amount),
  currency: e.currency,
  expenseDate: e.expenseDate,
  remarks: e.note,
  source: e.source,
  status: e.status,
  hasReceipt: !!e.receiptFileId,
  rejectReason: e.rejectReason,
  createdBy: names.get(e.createdById) ?? null,
  createdAt: e.createdAt,
  reviewedBy: e.reviewedById ? (names.get(e.reviewedById) ?? null) : null,
  reviewedAt: e.reviewedAt,
});

async function userNames(ids: (string | null)[]) {
  const list = [...new Set(ids.filter((i): i is string => !!i))];
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

/** Expenses of a trip (all drivers who ran it), newest first, with the approved total. */
export async function listExpenses(tripId: string, opts: { driverId?: string } = {}) {
  const rows = await prisma.driverExpense.findMany({
    where: { tripId, ...(opts.driverId ? { driverId: opts.driverId } : {}) },
    orderBy: { createdAt: 'desc' },
  });
  const names = await userNames(rows.flatMap((r) => [r.createdById, r.reviewedById]));
  const approved = round2(
    rows.filter((r) => r.status === 'APPROVED').reduce((a, r) => a + (toNumber(r.amount) ?? 0), 0),
  );
  const waiting = round2(
    rows.filter((r) => r.status === 'SUBMITTED').reduce((a, r) => a + (toNumber(r.amount) ?? 0), 0),
  );
  return { expenses: rows.map((r) => view(r, names)), approvedTotal: approved, submittedTotal: waiting };
}

export const carrierExpenses = async (tripId: string, carrierId: string) => {
  const t = await ownTrip(tripId, carrierId);
  return listExpenses(t.id);
};

async function createExpense(
  t: { id: string; carrierId: string | null; driverId: string | null },
  source: 'DRIVER' | 'CARRIER',
  byId: string,
  d: ExpenseInput,
  receipt?: Receipt,
  approveNow = false,
) {
  const carrierId = t.carrierId!;
  const driverId = t.driverId!;
  const settlement = await settlementFor(t.id, carrierId, driverId);
  if (settlement.status === 'SETTLED')
    throw new HttpError(409, 'SETTLED', 'This trip is already settled with the driver.');
  const key = receipt ? await storage.save(receipt.data, receipt.ext) : null;
  try {
    const created = await prisma.$transaction(async (tx) => {
      const e = await tx.driverExpense.create({
        data: {
          settlementId: settlement.id,
          tripId: t.id,
          driverId,
          type: d.type,
          amount: d.amount,
          currency: 'INR',
          expenseDate: d.expenseDate,
          note: d.remarks,
          source,
          status: approveNow ? 'APPROVED' : 'SUBMITTED',
          createdById: byId,
          ...(approveNow ? { reviewedById: byId, reviewedAt: new Date() } : {}),
        },
      });
      if (!receipt || !key) return e;
      const f = await tx.fileUpload.create({
        data: {
          companyId: carrierId,
          ownerType: 'DRIVER_EXPENSE',
          ownerId: e.id,
          docKey: 'receipt',
          fileName: receipt.fileName.slice(0, 120),
          mimeType: receipt.mimeType,
          size: receipt.data.length,
          storageKey: key,
          uploadedById: byId,
        },
      });
      return tx.driverExpense.update({ where: { id: e.id }, data: { receiptFileId: f.id } });
    });
    if (source === 'CARRIER') await recompute(settlement.id);
    return created;
  } catch (err) {
    if (key) await storage.delete(key);
    throw err;
  }
}

/** The driver's own trip expense: waits for the carrier to approve. */
export async function driverAddExpense(
  trip: { id: string; number: string; carrierId: string | null; driverId: string | null; status: string },
  by: Actor,
  d: ExpenseInput,
  receipt?: Receipt,
) {
  mayAdd(trip);
  const e = await createExpense(trip, 'DRIVER', by.id, d, receipt);
  await audit(
    by.id,
    'DRIVER_EXPENSE_SUBMITTED',
    { type: d.type, amount: d.amount, expenseId: e.id },
    { tripId: trip.id },
  );
  await notifyCarrier(trip.carrierId, {
    kind: 'EXPENSE_SUBMITTED',
    tripId: trip.id,
    title: `${by.name} submitted an expense on ${trip.number}`,
    body: `${d.type.toLowerCase()}: Rs. ${d.amount}`,
  });
  return e;
}

/**
 * The carrier desk records an expense on the driver's behalf. Approved at once only when the person may also review
 * expenses (owner, accounts); otherwise it waits for one of them like a driver's (maker-checker).
 */
export async function carrierAddExpense(
  tripId: string,
  carrierId: string,
  by: Actor,
  d: ExpenseInput,
  receipt?: Receipt,
  canReview = false,
) {
  const t = await ownTrip(tripId, carrierId);
  mayAdd(t);
  const e = await createExpense(t, 'CARRIER', by.id, d, receipt, canReview);
  await audit(by.id, 'DRIVER_EXPENSE_ADDED', { type: d.type, amount: d.amount, expenseId: e.id }, { tripId: t.id });
  return listExpenses(t.id);
}

async function ownExpense(expenseId: string, carrierId: string) {
  const e = await prisma.driverExpense.findUnique({ where: { id: expenseId }, include: { settlement: true } });
  if (!e || e.settlement.carrierId !== carrierId) throw notFound('That expense no longer exists.');
  return e;
}

/** Approve (reason ignored) or reject (reason required). The driver is told either way. */
export async function reviewExpense(
  expenseId: string,
  carrierId: string,
  by: Actor,
  approve: boolean,
  reason: string | null,
) {
  const e = await ownExpense(expenseId, carrierId);
  if (e.status !== 'SUBMITTED') throw new HttpError(409, 'WRONG_STATE', 'This expense has already been reviewed.');
  if (e.settlement.status === 'SETTLED') throw new HttpError(409, 'SETTLED', 'This trip is already settled.');
  if (!approve && !reason) throw badRequest('Say why you reject it.', { reason: 'Enter a reason for the driver.' });
  await prisma.driverExpense.update({
    where: { id: e.id },
    data: {
      status: approve ? 'APPROVED' : 'REJECTED',
      reviewedById: by.id,
      reviewedAt: new Date(),
      rejectReason: approve ? null : reason,
    },
  });
  await recompute(e.settlementId);
  const trip = await prisma.trip.findUnique({ where: { id: e.tripId }, select: { number: true } });
  const amount = toNumber(e.amount);
  await audit(
    by.id,
    approve ? 'DRIVER_EXPENSE_APPROVED' : 'DRIVER_EXPENSE_REJECTED',
    { type: e.type, amount, expenseId: e.id },
    { tripId: e.tripId, reason: reason ?? undefined },
  );
  await notifyDriver(e.driverId, {
    kind: approve ? 'EXPENSE_APPROVED' : 'EXPENSE_REJECTED',
    tripId: e.tripId,
    title: `Your ${e.type.toLowerCase()} expense on ${trip?.number ?? 'the trip'} was ${approve ? 'approved' : 'rejected'}`,
    body: approve ? `Rs. ${amount}` : (reason ?? undefined),
  });
  return listExpenses(e.tripId);
}

/** Remove an expense the desk added by mistake (or a driver one still waiting). Not after settlement. */
export async function deleteExpense(expenseId: string, carrierId: string, by: Actor, canReview = false) {
  const e = await ownExpense(expenseId, carrierId);
  if (e.settlement.status === 'SETTLED') throw new HttpError(409, 'SETTLED', 'This trip is already settled.');
  if (e.status === 'APPROVED' && !canReview)
    throw new HttpError(403, 'FORBIDDEN', 'Only the owner or accounts can remove an approved expense.');
  if (e.status === 'APPROVED' && e.source === 'DRIVER')
    throw new HttpError(409, 'WRONG_STATE', 'An approved driver expense cannot be removed.');
  await prisma.driverExpense.delete({ where: { id: e.id } });
  await recompute(e.settlementId);
  await audit(
    by.id,
    'DRIVER_EXPENSE_DELETED',
    { type: e.type, amount: toNumber(e.amount), expenseId: e.id },
    { tripId: e.tripId },
  );
  return listExpenses(e.tripId);
}

/** Streams the receipt of an expense of this trip. The caller has checked the trip is visible to the requester. */
export async function sendReceipt(res: Response, tripId: string, expenseId: string, driverId?: string) {
  const e = await prisma.driverExpense.findFirst({
    where: { id: expenseId, tripId, ...(driverId ? { driverId } : {}) },
  });
  if (!e?.receiptFileId) throw notFound('No receipt was uploaded.');
  const f = await prisma.fileUpload.findUnique({ where: { id: e.receiptFileId } });
  const data = f ? await storage.read(f.storageKey).catch(() => null) : null;
  if (!f || !data) throw notFound('The receipt could not be found.');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}
