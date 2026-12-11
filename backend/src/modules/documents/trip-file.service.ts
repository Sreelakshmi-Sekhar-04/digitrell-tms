import type { Response } from 'express';
import { prisma } from '../../lib/prisma';
import { storage } from '../../lib/storage';
import { HttpError, notFound } from '../../errors/http-error';
import type { TripFileKind } from '../../constants/portal.constants';
import { POD_FILE_TYPES } from './pod-photo.service';

/**
 * Photos and PDFs the portals attach to a trip: a driver's issue photo, the consignee's receipt photos.
 * Stored as FileUpload (ownerType TRIP_FILE, ownerId = trip id, docKey = "<kind>:<ref>").
 * Every caller has already checked that the trip is visible to the requester.
 */

export const TRIP_FILE_MAX = 5 * 1024 * 1024;
const MAX_PER_TRIP = 20;

export function readTripFile(file: Express.Multer.File | undefined) {
  if (!file) return undefined;
  const ext = POD_FILE_TYPES[file.mimetype];
  if (!ext) throw new HttpError(400, 'FILE_TYPE', 'Upload a JPG, PNG, WebP or PDF file.');
  return { data: file.buffer, ext, mimeType: file.mimetype, fileName: file.originalname };
}

export async function saveTripFile(
  tripId: string,
  companyId: string,
  byId: string,
  kind: TripFileKind,
  ref: string,
  f: NonNullable<ReturnType<typeof readTripFile>>,
) {
  const count = await prisma.fileUpload.count({ where: { ownerType: 'TRIP_FILE', ownerId: tripId, replacedAt: null } });
  if (count >= MAX_PER_TRIP)
    throw new HttpError(409, 'TOO_MANY_FILES', 'This shipment already has the most files allowed.');
  const key = await storage.save(f.data, f.ext);
  try {
    return await prisma.fileUpload.create({
      data: {
        companyId,
        ownerType: 'TRIP_FILE',
        ownerId: tripId,
        docKey: `${kind}:${ref}`,
        fileName: f.fileName.slice(0, 120),
        mimeType: f.mimeType,
        size: f.data.length,
        storageKey: key,
        uploadedById: byId,
      },
    });
  } catch (err) {
    await storage.delete(key);
    throw err;
  }
}

/** The trip's portal files, optionally only some kinds, oldest first. */
export async function listTripFiles(tripId: string, kinds?: readonly TripFileKind[]) {
  const rows = await prisma.fileUpload.findMany({
    where: { ownerType: 'TRIP_FILE', ownerId: tripId, replacedAt: null },
    orderBy: { createdAt: 'asc' },
  });
  return rows
    .map((r) => ({ row: r, kind: r.docKey.split(':')[0] as TripFileKind, ref: r.docKey.split(':')[1] ?? null }))
    .filter((x) => !kinds || kinds.includes(x.kind))
    .map(({ row, kind, ref }) => ({
      id: row.id,
      kind,
      ref,
      fileName: row.fileName,
      mimeType: row.mimeType,
      size: row.size,
      uploadedById: row.uploadedById,
      createdAt: row.createdAt,
    }));
}

/** Streams one portal file of the trip inline. */
export async function sendTripFile(res: Response, tripId: string, fileId: string, kinds?: readonly TripFileKind[]) {
  const f = await prisma.fileUpload.findFirst({
    where: { id: fileId, ownerType: 'TRIP_FILE', ownerId: tripId, replacedAt: null },
  });
  if (!f || (kinds && !kinds.includes(f.docKey.split(':')[0] as TripFileKind)))
    throw notFound('That file no longer exists.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('That file could not be found.');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}
