import type { Response } from 'express';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { storage } from '../../lib/storage';
import { HttpError, notFound } from '../../errors/http-error';
import type { Actor } from '../../types/auth.types';
import { notifyCarrier, notifyShipper } from '../notifications/notification.service';

/**
 * Driver field reports: a problem the driver reports from the driver app (breakdown, delay, pickup not ready...).
 * Stored as a TripException with source DRIVER and status REPORTED → ACKNOWLEDGED. A report changes no trip status:
 * the dispatcher reads it and, when needed, raises a problem through the existing exception flow (which puts the
 * trip on hold and runs the fix and approval steps). Carrier and shipper desk users both see the reports.
 */

export const FIELD_REPORT_KINDS = [
  'BREAKDOWN',
  'DELAY',
  'ACCIDENT',
  'PICKUP_NOT_READY',
  'DELIVERY_LOCATION_UNAVAILABLE',
  'CARGO_ISSUE',
  'OTHER',
] as const;
export type FieldReportKind = (typeof FIELD_REPORT_KINDS)[number];

export const FIELD_REPORT_LABEL: Record<FieldReportKind, string> = {
  BREAKDOWN: 'Breakdown',
  DELAY: 'Delay',
  ACCIDENT: 'Accident',
  PICKUP_NOT_READY: 'Pickup not ready',
  DELIVERY_LOCATION_UNAVAILABLE: 'Delivery location unavailable',
  CARGO_ISSUE: 'Cargo issue',
  OTHER: 'Other',
};

/** Trip statuses in which a driver can report (assigned until delivered). */
export const REPORTABLE_STATUSES = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD', 'DELIVERED'];

export const FIELD_PHOTO_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};
export const FIELD_PHOTO_MAX = 5 * 1024 * 1024;
const OWNER_TYPE = 'TRIP_EXCEPTION';

export interface FieldReportInput {
  kind: FieldReportKind;
  description: string;
  location: string | null;
  occurredAt: Date | null;
}
export type UploadedFile = { data: Buffer; ext: string; mimeType: string; fileName: string };

/** Reads an optional photo or document from multer; refuses other file types. */
export function readFieldFile(file: Express.Multer.File | undefined): UploadedFile | undefined {
  if (!file) return undefined;
  const ext = FIELD_PHOTO_TYPES[file.mimetype];
  if (!ext) throw new HttpError(400, 'FILE_TYPE', 'Upload a JPG, PNG, WebP or PDF file.');
  return { data: file.buffer, ext, mimeType: file.mimetype, fileName: file.originalname };
}

/** Saves a report with its optional photo, audits it and tells the carrier and shipper desks. */
export async function createFieldReport(
  trip: { id: string; number: string; status: string; shipperId: string; carrierId: string | null },
  by: Actor,
  d: FieldReportInput,
  file?: UploadedFile,
) {
  if (!REPORTABLE_STATUSES.includes(trip.status))
    throw new HttpError(409, 'WRONG_STATE', 'Problems can be reported while the trip is assigned to you and not yet closed.');
  const key = file ? await storage.save(file.data, file.ext) : null;
  try {
    const ex = await prisma.$transaction(async (db) => {
      const row = await db.tripException.create({
        data: {
          tripId: trip.id,
          kind: d.kind,
          description: d.description,
          source: 'DRIVER',
          status: 'REPORTED',
          reportedById: by.id,
          location: d.location,
          occurredAt: d.occurredAt ?? new Date(),
        },
      });
      if (file && key)
        await db.fileUpload.create({
          data: {
            companyId: trip.carrierId ?? trip.shipperId,
            ownerType: OWNER_TYPE,
            ownerId: row.id,
            docKey: 'PHOTO',
            fileName: file.fileName.slice(0, 120),
            mimeType: file.mimeType,
            size: file.data.length,
            storageKey: key,
            uploadedById: by.id,
          },
        });
      return row;
    });
    const kindLabel = FIELD_REPORT_LABEL[d.kind];
    await audit(
      by.id,
      'DRIVER_REPORT',
      { reportId: ex.id, kind: d.kind, kindLabel, description: d.description, location: d.location, driver: by.name },
      { tripId: trip.id },
    );
    const n = { kind: 'DRIVER_REPORT', tripId: trip.id, title: `${trip.number}: driver reported ${kindLabel.toLowerCase()}`, body: d.description };
    await notifyCarrier(trip.carrierId, n);
    await notifyShipper(trip.shipperId, n).catch(() => undefined);
    return ex.id;
  } catch (err) {
    if (key) await storage.delete(key);
    throw err;
  }
}

/** Reports on one trip, newest first, as desk users and the driver see them. */
export async function listFieldReports(tripId: string) {
  const rows = await prisma.tripException.findMany({
    where: { tripId, source: 'DRIVER' },
    orderBy: { createdAt: 'desc' },
  });
  const ids = rows.map((r) => r.id);
  const [files, users] = await Promise.all([
    ids.length
      ? prisma.fileUpload.findMany({ where: { ownerType: OWNER_TYPE, ownerId: { in: ids } }, select: { ownerId: true } })
      : [],
    prisma.user.findMany({
      where: { id: { in: rows.flatMap((r) => [r.reportedById, r.decidedById]).filter((x): x is string => !!x) } },
      select: { id: true, name: true },
    }),
  ]);
  const withFile = new Set(files.map((f) => f.ownerId));
  const name = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    kindLabel: FIELD_REPORT_LABEL[r.kind as FieldReportKind] ?? r.kind,
    description: r.description,
    location: r.location,
    occurredAt: r.occurredAt,
    reportedAt: r.createdAt,
    reportedBy: r.reportedById ? (name.get(r.reportedById) ?? null) : null,
    status: r.status,
    acknowledgedAt: r.decidedAt,
    acknowledgedBy: r.decidedById ? (name.get(r.decidedById) ?? null) : null,
    hasPhoto: withFile.has(r.id),
  }));
}

/** A report on a trip the caller may see (`tripWhere` carries the caller's scope), or 404. */
export async function scopedReport(reportId: string, tripWhere: Record<string, unknown>) {
  const r = await prisma.tripException.findFirst({
    where: { id: reportId, source: 'DRIVER', trip: tripWhere },
    include: { trip: { select: { id: true, number: true } } },
  });
  if (!r) throw notFound('That report no longer exists.');
  return r;
}

/** The dispatcher has read the report. */
export async function acknowledgeFieldReport(reportId: string, carrierId: string, by: Actor) {
  const r = await scopedReport(reportId, { carrierId });
  if (r.status !== 'REPORTED') throw new HttpError(409, 'ALREADY_RECORDED', 'This report is already acknowledged.');
  await prisma.tripException.update({
    where: { id: r.id },
    data: { status: 'ACKNOWLEDGED', decidedById: by.id, decidedAt: new Date() },
  });
  await audit(by.id, 'DRIVER_REPORT_ACKNOWLEDGED', { reportId: r.id, by: by.name }, { tripId: r.trip.id });
}

/** Streams a report's photo or document inline (scope already checked by scopedReport). */
export async function sendFieldReportFile(res: Response, reportId: string) {
  const f = await prisma.fileUpload.findFirst({
    where: { ownerType: OWNER_TYPE, ownerId: reportId, replacedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!f) throw notFound('No photo was attached to this report.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('The photo could not be found.');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}
