import { prisma } from '../../lib/prisma';
import { storage } from '../../lib/storage';
import { notFound } from '../../errors/http-error';
import { FILE_OWNER_DRIVER, FILE_OWNER_DRIVER_EXPENSE } from '../../constants/carrier.constants';
import type { Prisma } from '@prisma/client';

/** Stored papers of the driver app: expense receipts (DRIVER_EXPENSE) and the licence photo (DRIVER). companyId is the carrier. */

type Db = Prisma.TransactionClient | typeof prisma;

export async function saveFile(
  db: Db,
  p: { carrierId: string; userId: string; ownerType: string; ownerId: string; docKey: string; file: Express.Multer.File; key: string },
) {
  return db.fileUpload.create({
    data: {
      companyId: p.carrierId,
      ownerType: p.ownerType,
      ownerId: p.ownerId,
      docKey: p.docKey,
      fileName: p.file.originalname.slice(0, 120),
      mimeType: p.file.mimetype,
      size: p.file.size,
      storageKey: p.key,
      uploadedById: p.userId,
    },
  });
}

async function send(f: { storageKey: string; mimeType: string; fileName: string } | null) {
  if (!f) throw notFound('There is no file here.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('The file could not be found.');
  return { data, mimeType: f.mimeType, fileName: f.fileName };
}

/** The receipt of one expense, only when it belongs to this carrier (and, for a driver, to this driver). */
export async function readReceipt(carrierId: string, expenseId: string, driverId?: string) {
  const e = await prisma.driverExpense.findFirst({
    where: { id: expenseId, carrierId, ...(driverId ? { driverId } : {}) },
    select: { receiptFileId: true },
  });
  if (!e?.receiptFileId) throw notFound('There is no receipt for this expense.');
  const f = await prisma.fileUpload.findFirst({
    where: { id: e.receiptFileId, companyId: carrierId, ownerType: FILE_OWNER_DRIVER_EXPENSE, ownerId: expenseId },
  });
  return send(f);
}

/** The live licence photo of one driver of this carrier. */
export async function readLicence(carrierId: string, driverId: string) {
  const f = await prisma.fileUpload.findFirst({
    where: { companyId: carrierId, ownerType: FILE_OWNER_DRIVER, ownerId: driverId, docKey: 'licence', replacedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  return send(f);
}

/** Sends a stored file as a download that the browser never sniffs or runs (attachment + nosniff). */
export function sendFile(res: import('express').Response, f: { data: Buffer; mimeType: string; fileName: string }) {
  res
    .set('X-Content-Type-Options', 'nosniff')
    .set('Content-Disposition', `attachment; filename="${f.fileName.replace(/[^\w.\- ]/g, '_')}"`)
    .type(f.mimeType)
    .send(f.data);
}
