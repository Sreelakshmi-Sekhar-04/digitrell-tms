import type { Response } from 'express';
import { prisma } from '../../lib/prisma';
import { storage } from '../../lib/storage';
import { HttpError, notFound } from '../../errors/http-error';
import { POD_FILE_TYPES } from './pod-photo.service';

/**
 * POD pages: one FileUpload per page (ownerType POD_PAGE). A page is stored with ownerId = the trip id first; when the
 * POD document is created (billing.service podReceivedTx) the pages move to ownerId = that document. Pages are never
 * deleted: a rejected POD keeps its pages and a new POD is uploaded beside it.
 */
export const POD_PAGE_MAX_FILE = 5 * 1024 * 1024;
export const POD_PAGE_MAX_FILES = 10;

export type PodPageFile = { data: Buffer; ext: string; mimeType: string; fileName: string };

/** Validates the uploaded files (type, at least one) and returns them in upload order. */
export function readPodPages(files: Express.Multer.File[] | undefined): PodPageFile[] {
  if (!files?.length)
    throw new HttpError(400, 'VALIDATION_FAILED', 'Add at least one photo or PDF page of the signed LR.', {
      files: 'Add the POD pages.',
    });
  return files.map((f) => {
    const ext = POD_FILE_TYPES[f.mimetype];
    if (!ext) throw new HttpError(400, 'FILE_TYPE', 'Upload JPG, PNG, WebP or PDF files.');
    return { data: f.buffer, ext, mimeType: f.mimetype, fileName: f.originalname };
  });
}

/** Stores the pages (ownerId = trip id) and returns the FileUpload ids in page order. Files are removed again on failure. */
export async function storePodPages(tripId: string, companyId: string, byId: string, pages: PodPageFile[]) {
  const keys: string[] = [];
  try {
    const ids: string[] = [];
    for (const [i, p] of pages.entries()) {
      const key = await storage.save(p.data, p.ext);
      keys.push(key);
      const row = await prisma.fileUpload.create({
        data: {
          companyId,
          ownerType: 'POD_PAGE',
          ownerId: tripId,
          docKey: `page:${i + 1}`,
          fileName: p.fileName.slice(0, 120),
          mimeType: p.mimeType,
          size: p.data.length,
          storageKey: key,
          uploadedById: byId,
        },
      });
      ids.push(row.id);
    }
    return ids;
  } catch (err) {
    await Promise.all(keys.map((k) => storage.delete(k)));
    throw err;
  }
}

/** Removes pages that were stored for an upload that was then refused (they were never attached to a POD). */
export async function discardPodPages(ids: string[]) {
  const rows = await prisma.fileUpload.findMany({ where: { id: { in: ids }, ownerType: 'POD_PAGE' } });
  await prisma.fileUpload.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await Promise.all(rows.map((r) => storage.delete(r.storageKey)));
}

/** The trip's PODs (newest first) with status, reason and pages. Safe for the carrier and the driver (no money). */
export async function podSummary(tripId: string) {
  const docs = await prisma.document.findMany({ where: { tripId, kind: 'POD' }, orderBy: { createdAt: 'desc' } });
  const pages = await prisma.fileUpload.findMany({
    where: { ownerType: 'POD_PAGE', ownerId: { in: [tripId, ...docs.map((d) => d.id)] } },
    orderBy: { createdAt: 'asc' },
  });
  const rows = docs.map((d) => ({
    id: d.id,
    status: d.podStatus ?? (d.isVoid ? 'REJECTED' : 'APPROVED'),
    uploadedAt: d.createdAt,
    remarks: d.remarks,
    rejectReason: d.rejectReason,
    verifiedAt: d.verifiedAt,
    pages: pages.filter((p) => p.ownerId === d.id).map((p) => ({ id: p.id, fileName: p.fileName, mimeType: p.mimeType })),
  }));
  // The status that matters now: the newest POD that is not voided.
  const current = rows[0] ?? null;
  return { current, history: rows.slice(1), canUpload: !current || current.status === 'REJECTED' };
}

/** Streams one POD page of the trip (caller has checked the trip is visible to the requester). */
export async function sendPodPage(res: Response, tripId: string, fileId: string) {
  const docs = await prisma.document.findMany({ where: { tripId, kind: 'POD' }, select: { id: true } });
  const f = await prisma.fileUpload.findFirst({
    where: { id: fileId, ownerType: 'POD_PAGE', ownerId: { in: [tripId, ...docs.map((d) => d.id)] } },
  });
  if (!f) throw notFound('That file no longer exists.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('That file could not be found.');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}
