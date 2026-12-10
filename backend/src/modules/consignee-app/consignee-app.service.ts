import type { Address, Consignee, ConsigneeReceipt, Document, Trip, TripMaterial } from '@prisma/client';
import type { Response } from 'express';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { storage } from '../../lib/storage';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import type { Actor } from '../../types/auth.types';
import { istDay } from '../../utils/date.utils';
import { notifyCarrier, notifyShipper } from '../notifications/notification.service';
import { FIELD_STATUS_LABEL } from '../driver-app/driver-app.constants';
import type { UploadedFile } from '../field-reports/field-report.service';

/**
 * The consignee app. Every query is scoped to the signed-in consignee (Trip.consigneeId and the shipper company).
 * Views are built field by field: no rates, budgets, quotes, invoices, claims or internal notes are ever returned.
 * The consignee's receipt is its own record (ConsigneeReceipt); it never moves the trip status.
 */

export interface ConsigneeScope {
  consigneeId: string;
  shipperId: string;
}

const PHOTO_OWNER = 'CONSIGNEE_RECEIPT';
const MAX_PHOTOS = 6;
const CLOSED = ['CANCELLED'];
const BEFORE_TRUCK = ['REQUEST_RECEIVED', 'BOOKED', 'QUOTES_REQUESTED', 'QUOTES_RECEIVED', 'AWARDED', 'SOURCING_TRUCK'];
const AFTER_DELIVERY = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'];

type ConsigneeTrip = Trip & {
  pickupAddress: Address | null;
  dropAddress: Address | null;
  consignee: Consignee | null;
  consigneeReceipt: ConsigneeReceipt | null;
  materials: TripMaterial[];
  documents: Document[];
  shipper: { name: string };
  carrier: { name: string } | null;
};

const include = {
  pickupAddress: true,
  dropAddress: true,
  consignee: true,
  consigneeReceipt: true,
  materials: { orderBy: { position: 'asc' as const } },
  documents: { where: { isVoid: false, kind: 'LR' } },
  shipper: { select: { name: true } },
  carrier: { select: { name: true } },
};
const scopeWhere = (s: ConsigneeScope) => ({ consigneeId: s.consigneeId, shipperId: s.shipperId });
const wrongState = (code: string, m: string) => new HttpError(409, code, m);

async function ownTrip(tripId: string, s: ConsigneeScope): Promise<ConsigneeTrip> {
  const t = await prisma.trip.findFirst({ where: { id: tripId, ...scopeWhere(s) }, include });
  if (!t) throw notFound('That shipment is not addressed to you.');
  return t;
}

/** Truck at the gate: Reached drop is recorded, or the driver already marked it delivered. */
async function arrived(t: Trip) {
  if (AFTER_DELIVERY.includes(t.status)) return true;
  if (t.status !== 'IN_TRANSIT' && t.status !== 'ON_HOLD') return false;
  return !!(await prisma.auditLog.findFirst({ where: { tripId: t.id, action: 'TRACK_REACHED_DROP' }, select: { id: true } }));
}

/** Which list a shipment belongs to on Home and Incoming shipments. */
function bucketOf(t: ConsigneeTrip): 'EXCEPTION' | 'PENDING_CONFIRMATION' | 'IN_TRANSIT' | 'TODAY' | 'EXPECTED' | 'DONE' | 'CANCELLED' {
  const r = t.consigneeReceipt;
  if (t.status === 'CANCELLED') return 'CANCELLED';
  if (r?.confirmedAt) return r.decision === 'REJECTED' || r.shortageQty > 0 || r.damagedQty > 0 ? 'EXCEPTION' : 'DONE';
  if (t.status === 'ON_HOLD') return 'EXCEPTION';
  if (AFTER_DELIVERY.includes(t.status)) return 'PENDING_CONFIRMATION';
  const due = t.eta ?? t.pickupDate;
  if (t.status === 'IN_TRANSIT') return due && istDay(due) === istDay(new Date()) ? 'TODAY' : 'IN_TRANSIT';
  return 'EXPECTED';
}

const statusLabel = (status: string) => (BEFORE_TRUCK.includes(status) ? 'Scheduled' : (FIELD_STATUS_LABEL[status] ?? status));

function card(t: ConsigneeTrip) {
  return {
    id: t.id,
    number: t.number,
    status: t.status,
    statusLabel: statusLabel(t.status),
    bucket: bucketOf(t),
    shipper: t.shipper.name,
    from: t.pickupAddress ? `${t.pickupAddress.name}, ${t.pickupAddress.city}` : null,
    to: t.dropAddress ? `${t.dropAddress.name}, ${t.dropAddress.city}` : null,
    pickupDate: t.pickupDate,
    eta: t.eta,
    deliveredAt: t.deliveredAt,
    material: t.material,
    truckNumber: t.truckNumber,
    confirmed: !!t.consigneeReceipt?.confirmedAt,
    decision: t.consigneeReceipt?.decision ?? null,
  };
}

async function photosOf(tripId: string) {
  return prisma.fileUpload.findMany({
    where: { ownerType: PHOTO_OWNER, ownerId: tripId, replacedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, fileName: true, mimeType: true, createdAt: true },
  });
}

/** The receipt as both the consignee and the shipper desk see it. */
export async function receiptView(t: { id: string; consigneeReceipt: ConsigneeReceipt | null }) {
  const r = t.consigneeReceipt;
  const photos = await photosOf(t.id);
  if (!r && !photos.length) return null;
  const by = r?.confirmedById ? await prisma.user.findUnique({ where: { id: r.confirmedById }, select: { name: true } }) : null;
  return {
    readyAt: r?.readyAt ?? null,
    readinessNote: r?.readinessNote ?? null,
    receivedAt: r?.receivedAt ?? null,
    receivedQty: r?.receivedQty ?? null,
    shortageQty: r?.shortageQty ?? 0,
    damagedQty: r?.damagedQty ?? 0,
    remarks: r?.remarks ?? null,
    decision: r?.decision ?? null,
    rejectReason: r?.rejectReason ?? null,
    confirmedAt: r?.confirmedAt ?? null,
    confirmedBy: by?.name ?? null,
    photos: photos.map((p) => ({ id: p.id, fileName: p.fileName, mimeType: p.mimeType, at: p.createdAt })),
  };
}

export async function me(userId: string, s: ConsigneeScope) {
  const [c, user, shipper] = await Promise.all([
    prisma.consignee.findUniqueOrThrow({ where: { id: s.consigneeId } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    prisma.company.findUniqueOrThrow({ where: { id: s.shipperId }, select: { name: true } }),
  ]);
  return {
    consignee: {
      code: c.code,
      name: c.name,
      contactName: c.contactName,
      email: user.email,
      mobile: c.mobile,
      altPhone: c.altPhone,
      address: [c.line1, c.line2, c.city, c.state, c.postalCode, c.country].filter(Boolean).join(', '),
      deliveryNotes: c.deliveryNotes,
      shipper: shipper.name,
    },
  };
}

/** Incoming shipments (scope incoming) with counts per list, or Delivery history (scope history). */
export async function listShipments(s: ConsigneeScope, scope: 'incoming' | 'history') {
  const trips = (await prisma.trip.findMany({
    where: { ...scopeWhere(s) },
    include,
    orderBy: { createdAt: 'desc' },
    take: 300,
  })) as ConsigneeTrip[];
  const cards = trips.map(card);
  const history = (c: ReturnType<typeof card>) => c.confirmed || c.bucket === 'CANCELLED' || ['CLOSED'].includes(c.status);
  const list = scope === 'history' ? cards.filter(history) : cards.filter((c) => !history(c) || c.bucket === 'EXCEPTION');
  const counts: Record<string, number> = { EXPECTED: 0, TODAY: 0, IN_TRANSIT: 0, PENDING_CONFIRMATION: 0, EXCEPTION: 0, DELIVERED: 0 };
  for (const c of cards) {
    if (c.bucket in counts && !(c.confirmed && c.bucket !== 'EXCEPTION')) counts[c.bucket] += 1;
    if (c.confirmed && c.decision === 'ACCEPTED') counts.DELIVERED += 1;
  }
  return { shipments: list, counts };
}

export async function shipmentDetail(tripId: string, s: ConsigneeScope) {
  const t = await ownTrip(tripId, s);
  const events = await prisma.auditLog.findMany({
    where: { tripId: t.id, action: { in: ['TRACK_LOADED', 'TRACK_LOCATION', 'TRACK_REACHED_DROP', 'DELIVERED', 'CONSIGNEE_READY', 'CONSIGNEE_CONFIRMED'] } },
    orderBy: { createdAt: 'asc' },
    select: { action: true, createdAt: true, data: true },
  });
  const label: Record<string, string> = {
    TRACK_LOADED: 'Dispatched from pickup',
    TRACK_LOCATION: 'Location update',
    TRACK_REACHED_DROP: 'Truck arrived at your location',
    DELIVERED: 'Driver marked delivered',
    CONSIGNEE_READY: 'You marked ready to receive',
    CONSIGNEE_CONFIRMED: 'You confirmed the receipt',
  };
  const truckVisible = !BEFORE_TRUCK.includes(t.status) && t.status !== 'CANCELLED';
  return {
    shipment: {
      ...card(t),
      carrier: t.carrier?.name ?? null,
      lrNumber: t.documents[0]?.number ?? null,
      cargo: {
        weightKg: t.weightKg != null ? Number(t.weightKg) : null,
        lines: t.materials.map((m) => ({ name: m.name, packageQty: m.packageQty, packageUnit: m.packageUnit })),
        totalPackages: t.materials.reduce((n, m) => n + m.packageQty, 0) || null,
      },
      truck: truckVisible && t.truckNumber ? { number: t.truckNumber, driverName: t.driverName, driverPhone: t.driverPhone } : null,
      lastLocation: truckVisible ? t.lastLocation : null,
      onHold: t.status === 'ON_HOLD',
      driverDelivery: t.deliveredAt ? { at: t.deliveredAt, goodQty: t.goodQty, damagedQty: t.damagedQty } : null,
      canMarkReady: !AFTER_DELIVERY.includes(t.status) && !CLOSED.includes(t.status) && !t.consigneeReceipt?.confirmedAt,
      canConfirm: !t.consigneeReceipt?.confirmedAt && !CLOSED.includes(t.status) && (await arrived(t)),
      receipt: await receiptView(t),
      timeline: events.map((e) => ({
        label: label[e.action] ?? e.action,
        at: e.createdAt,
        location: ((e.data ?? {}) as { location?: string }).location ?? null,
      })),
    },
  };
}

/** Ready to receive (dock free, staff present), with an optional note for the driver. */
export async function markReady(tripId: string, s: ConsigneeScope, by: Actor, note: string | null) {
  const t = await ownTrip(tripId, s);
  if (AFTER_DELIVERY.includes(t.status) || CLOSED.includes(t.status))
    throw wrongState('WRONG_STATE', 'This shipment is already delivered or cancelled.');
  await prisma.consigneeReceipt.upsert({
    where: { tripId: t.id },
    update: { readyAt: new Date(), readinessNote: note },
    create: { tripId: t.id, consigneeId: s.consigneeId, readyAt: new Date(), readinessNote: note },
  });
  await audit(by.id, 'CONSIGNEE_READY', { note }, { tripId: t.id });
  await notifyCarrier(t.carrierId, { kind: 'CONSIGNEE_READY', tripId: t.id, title: `${t.number}: consignee is ready to receive`, body: note ?? undefined });
}

export interface ConfirmInput {
  receivedAt: Date;
  receivedQty: number;
  shortageQty: number;
  damagedQty: number;
  remarks: string | null;
  decision: 'ACCEPTED' | 'REJECTED';
  rejectReason: string | null;
}

/** The consignee confirms the receipt once; it is final and audited, and the shipper (and carrier) are told. */
export async function confirmReceipt(tripId: string, s: ConsigneeScope, by: Actor, d: ConfirmInput) {
  const t = await ownTrip(tripId, s);
  if (CLOSED.includes(t.status)) throw wrongState('WRONG_STATE', 'This shipment was cancelled.');
  if (t.consigneeReceipt?.confirmedAt) throw wrongState('ALREADY_RECORDED', 'You have already confirmed this delivery.');
  if (!(await arrived(t))) throw wrongState('OUT_OF_ORDER', 'You can confirm once the truck has arrived at your location.');
  // Not before the truck left the pickup (the planned pickup date is not used: trucks often load early).
  const departed = await prisma.auditLog.findFirst({
    where: { tripId: t.id, action: 'TRACK_LOADED' },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  // Compared to the minute: the form gives a time without seconds.
  if (departed && d.receivedAt.getTime() < Math.floor(departed.createdAt.getTime() / 60_000) * 60_000)
    throw badRequest('The receipt time is before the truck left the pickup.', {
      receivedAt: 'The receipt time is before the truck left the pickup.',
    });
  const data = { ...d, confirmedById: by.id, confirmedAt: new Date() };
  await prisma.consigneeReceipt.upsert({
    where: { tripId: t.id },
    update: data,
    create: { tripId: t.id, consigneeId: s.consigneeId, ...data },
  });
  const issue = d.decision === 'REJECTED' || d.shortageQty > 0 || d.damagedQty > 0;
  await audit(
    by.id,
    'CONSIGNEE_CONFIRMED',
    { decision: d.decision, receivedQty: d.receivedQty, shortageQty: d.shortageQty, damagedQty: d.damagedQty, remarks: d.remarks, receivedAt: d.receivedAt.toISOString() },
    { tripId: t.id, reason: d.rejectReason ?? undefined },
  );
  const n = {
    kind: issue ? 'CONSIGNEE_ISSUE' : 'CONSIGNEE_CONFIRMED',
    tripId: t.id,
    title:
      d.decision === 'REJECTED'
        ? `${t.number}: consignee rejected the delivery`
        : issue
          ? `${t.number}: consignee reported ${[d.shortageQty && `${d.shortageQty} short`, d.damagedQty && `${d.damagedQty} damaged`].filter(Boolean).join(', ')}`
          : `${t.number}: consignee confirmed receipt`,
    body: d.rejectReason ?? d.remarks ?? undefined,
  };
  await notifyShipper(t.shipperId, n).catch(() => undefined);
  if (issue) await notifyCarrier(t.carrierId, n);
}

/** One photo of the cargo (shortage or damage), before the receipt is confirmed. */
export async function addPhoto(tripId: string, s: ConsigneeScope, by: Actor, file: UploadedFile | undefined) {
  const t = await ownTrip(tripId, s);
  if (!file) throw badRequest('Choose a photo.', { photo: 'Choose a photo.' });
  if (t.consigneeReceipt?.confirmedAt) throw wrongState('ALREADY_RECORDED', 'Photos can be added before you confirm the delivery.');
  if (!(await arrived(t))) throw wrongState('OUT_OF_ORDER', 'Photos can be added once the truck has arrived.');
  if ((await photosOf(t.id)).length >= MAX_PHOTOS) throw badRequest(`You can add up to ${MAX_PHOTOS} photos.`);
  const key = await storage.save(file.data, file.ext);
  const row = await prisma.fileUpload.create({
    data: {
      companyId: s.shipperId,
      ownerType: PHOTO_OWNER,
      ownerId: t.id,
      docKey: 'PHOTO',
      fileName: file.fileName.slice(0, 120),
      mimeType: file.mimeType,
      size: file.data.length,
      storageKey: key,
      uploadedById: by.id,
    },
  });
  await audit(by.id, 'CONSIGNEE_PHOTO_ADDED', { fileId: row.id }, { tripId: t.id });
  return row.id;
}

/** Streams a receipt photo; `tripWhere` carries the caller's scope (consignee, or shipper desk). */
export async function sendReceiptPhoto(res: Response, tripId: string, photoId: string, tripWhere: Record<string, unknown>) {
  const trip = await prisma.trip.findFirst({ where: { id: tripId, ...tripWhere }, select: { id: true } });
  if (!trip) throw notFound('That shipment is not available to you.');
  const f = await prisma.fileUpload.findFirst({ where: { id: photoId, ownerType: PHOTO_OWNER, ownerId: trip.id } });
  if (!f) throw notFound('That photo no longer exists.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('The photo could not be found.');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}
