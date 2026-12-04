import type { Response } from 'express';
import { prisma } from '../../lib/prisma';
import { storage } from '../../lib/storage';
import { notFound } from '../../errors/http-error';

/** Marker kept in Document.fileUrl when the POD photo is a stored upload (the link field is for the stand-in only). */
export const STORED_POD_PHOTO = 'stored:pod-photo';
export const POD_FILE_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};
export const POD_MAX_FILE = 5 * 1024 * 1024;

/** Streams the trip's live POD photo inline. The caller has already checked that the trip belongs to the requesting company. */
export async function sendPodPhoto(res: Response, tripId: string) {
  const f = await prisma.fileUpload.findFirst({
    where: { ownerType: 'TRIP_POD', ownerId: tripId, docKey: 'POD', replacedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!f) throw notFound('No POD photo has been uploaded for this shipment.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('The POD photo could not be found.');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}
