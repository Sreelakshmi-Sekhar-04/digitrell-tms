import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { storage } from '../../../lib/storage';
import { HttpError, notFound } from '../../../errors/http-error';
import { FILE_TYPES } from './fleet.constants';

export const DOC_KEYS = ['rcExpiry', 'insuranceExpiry', 'permitExpiry', 'fitnessExpiry', 'pucExpiry'] as const;
export type DocKey = (typeof DOC_KEYS)[number];

/**
 * AI READER HOOK (not built yet). When the reader exists, set extractStatus to PENDING here, enqueue the
 * job, and have it write the expiry date it finds to extractedJson and set DONE or FAILED. The carrier
 * keeps typing the date meanwhile. Today this does nothing but record NONE. No external calls.
 */
export async function queueExtraction(fileUploadId: string) {
  await prisma.fileUpload.update({ where: { id: fileUploadId }, data: { extractStatus: 'NONE' } });
}

/** Latest live file per doc key for the given trucks: Map<truckId, Map<docKey, file>>. */
export async function liveTruckFiles(truckIds: string[]) {
  const rows = truckIds.length
    ? await prisma.fileUpload.findMany({
        where: { ownerType: 'TRUCK', ownerId: { in: truckIds }, replacedAt: null },
        orderBy: { createdAt: 'asc' },
      })
    : [];
  const out = new Map<string, Map<string, { fileName: string; uploadedAt: string }>>();
  for (const r of rows) {
    if (!out.has(r.ownerId)) out.set(r.ownerId, new Map());
    out.get(r.ownerId)!.set(r.docKey, { fileName: r.fileName, uploadedAt: r.createdAt.toISOString() });
  }
  return out;
}

/** The document key from the URL; anything else is a 404. */
export const readDocKey = (v: string) => {
  if (!(DOC_KEYS as readonly string[]).includes(v)) throw notFound('That document does not exist.');
  return v;
};

const ownTruck = async (id: string, companyId: string) => {
  const t = await prisma.truck.findFirst({ where: { id, carrierId: companyId } });
  if (!t) throw notFound('That truck no longer exists.');
  return t;
};

const liveFile = (truckId: string, docKey: string) =>
  prisma.fileUpload.findFirst({
    where: { ownerType: 'TRUCK', ownerId: truckId, docKey, replacedAt: null },
    orderBy: { createdAt: 'desc' },
  });

/** Stores a new paper for a truck document; the previous live file is marked replaced. */
export async function uploadTruckDoc(
  companyId: string,
  userId: string,
  truckId: string,
  rawDocKey: string,
  file: Express.Multer.File | undefined,
) {
  const docKey = readDocKey(rawDocKey);
  const truck = await ownTruck(truckId, companyId);
  if (!file) throw new HttpError(400, 'NO_FILE', 'Choose a photo or PDF to upload.');
  const ext = FILE_TYPES[file.mimetype];
  if (!ext) throw new HttpError(400, 'FILE_TYPE', 'Upload a JPG, PNG, WebP or PDF file.');
  const key = await storage.save(file.buffer, ext);
  const created = await prisma.$transaction(async (tx) => {
    await tx.fileUpload.updateMany({
      where: { ownerType: 'TRUCK', ownerId: truck.id, docKey, replacedAt: null },
      data: { replacedAt: new Date() },
    });
    return tx.fileUpload.create({
      data: {
        companyId,
        ownerType: 'TRUCK',
        ownerId: truck.id,
        docKey,
        fileName: file.originalname.slice(0, 120),
        mimeType: file.mimetype,
        size: file.size,
        storageKey: key,
        uploadedById: userId,
      },
    });
  });
  await queueExtraction(created.id);
  await audit(userId, 'TRUCK_DOC_UPLOADED', {
    truckId: truck.id,
    docKey,
    fileId: created.id,
    fileName: created.fileName,
  });
  return {
    docKey,
    fileName: created.fileName,
    mimeType: created.mimeType,
    size: created.size,
    uploadedAt: created.createdAt.toISOString(),
    url: `/carrier/trucks/${truck.id}/documents/${docKey}/file`,
  };
}

/** The live file of a truck document, ready to send. */
export async function readTruckDocFile(companyId: string, truckId: string, rawDocKey: string) {
  const docKey = readDocKey(rawDocKey);
  const truck = await ownTruck(truckId, companyId);
  const f = await liveFile(truck.id, docKey);
  if (!f) throw notFound('No file has been uploaded for this document.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('The file could not be found. Please upload it again.');
  return { data, mimeType: f.mimeType, fileName: f.fileName };
}

export async function removeTruckDoc(companyId: string, userId: string, truckId: string, rawDocKey: string) {
  const docKey = readDocKey(rawDocKey);
  const truck = await ownTruck(truckId, companyId);
  const f = await liveFile(truck.id, docKey);
  if (!f) throw notFound('No file has been uploaded for this document.');
  // Marked replaced, not deleted: the row and the stored file stay for the audit trail.
  await prisma.fileUpload.update({ where: { id: f.id }, data: { replacedAt: new Date() } });
  await audit(userId, 'TRUCK_DOC_REMOVED', { truckId: truck.id, docKey, fileId: f.id, fileName: f.fileName });
}
