import type { Prisma, TripStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, notFound } from '../../errors/http-error';
import type { Actor } from '../../types/auth.types';
import { istDay } from '../../utils/date.utils';
import { RECEIPT_STATUSES } from '../../constants/portal.constants';
import { notifyCarrier } from '../notifications/notification.service';
import { listTripFiles, saveTripFile, type readTripFile } from '../documents/trip-file.service';
import { recordReceipt } from './receipt.service';
import type { ReceiptInput } from './consignee-portal.validation';
import { consigneeShipmentRow, consigneeShipmentView, type ShipmentRow } from './consignee-portal.mapper';

/**
 * Consignee portal (`/api/consignee`). A consignee sees only shipments whose receiving party is their own
 * consignee record (of the shipper that created it), and only the fields in consignee-portal.mapper.ts.
 * Their receipt is recorded apart from the driver's "Delivered" and never changes the trip status.
 */

export interface ConsigneeCtx {
  consigneeId: string;
  shipperId: string;
  actor: Actor;
}

const conflict = (code: string, message: string) => new HttpError(409, code, message);

const rowInclude = {
  pickupAddress: true,
  dropAddress: true,
  carrier: { select: { name: true } },
  confirmation: true,
  exceptions: { orderBy: { createdAt: 'desc' as const } },
  shipper: { select: { name: true } },
} satisfies Prisma.TripInclude;

const mine = (ctx: ConsigneeCtx): Prisma.TripWhereInput => ({ consigneeId: ctx.consigneeId, shipperId: ctx.shipperId });

async function myShipment(tripId: string, ctx: ConsigneeCtx) {
  const t = await prisma.trip.findFirst({
    where: { id: tripId, ...mine(ctx) },
    include: { ...rowInclude, materials: { orderBy: { position: 'asc' } }, documents: true },
  });
  if (!t) throw notFound('That shipment is not addressed to you.');
  return t;
}

const DONE: TripStatus[] = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'];

/** Which list a shipment belongs to on the consignee's Home. */
function bucketOf(t: ShipmentRow, reachedDrop: boolean, today: string) {
  const b = {
    expected: !DONE.includes(t.status) && t.status !== 'CANCELLED',
    today: false,
    inTransit: ['IN_TRANSIT', 'ON_HOLD'].includes(t.status),
    delivered: DONE.includes(t.status),
    pendingConfirmation: !t.confirmation && (DONE.includes(t.status) || (t.status === 'IN_TRANSIT' && reachedDrop)),
    attention:
      t.status === 'ON_HOLD' ||
      t.exceptions.some((x) => !['RESOLVED', 'NOTICE'].includes(x.status)) ||
      ['PARTIAL', 'ACCEPTED_WITH_DISCREPANCY', 'REJECTED'].includes(t.confirmation?.outcome ?? ''),
  };
  const when = t.eta ?? t.reportingAt ?? t.pickupDate;
  b.today = b.expected && !!when && istDay(when) === today;
  return b;
}

async function reachedDrop(tripIds: string[]) {
  const rows = tripIds.length
    ? await prisma.auditLog.findMany({
        where: { tripId: { in: tripIds }, action: 'TRACK_REACHED_DROP' },
        select: { tripId: true },
      })
    : [];
  return new Set(rows.map((r) => r.tripId!));
}

export async function consigneeHome(ctx: ConsigneeCtx) {
  const trips = await prisma.trip.findMany({
    where: { ...mine(ctx), status: { not: 'CANCELLED' } },
    include: rowInclude,
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
  const atDrop = await reachedDrop(trips.map((t) => t.id));
  const today = istDay(new Date());
  const lists = {
    expected: [],
    today: [],
    inTransit: [],
    delivered: [],
    pendingConfirmation: [],
    attention: [],
  } as Record<string, ReturnType<typeof consigneeShipmentRow>[]>;
  for (const t of trips) {
    const b = bucketOf(t, atDrop.has(t.id), today);
    const row = consigneeShipmentRow(t, atDrop.has(t.id));
    for (const k of Object.keys(lists)) if (b[k as keyof typeof b]) lists[k].push(row);
  }
  const consignee = await prisma.consignee.findUnique({ where: { id: ctx.consigneeId }, select: { name: true } });
  return {
    consigneeName: consignee?.name ?? null,
    counts: Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, v.length])),
    // Short lists for Home; the full lists are on Incoming shipments and Delivery history.
    today: lists.today.slice(0, 10),
    pendingConfirmation: lists.pendingConfirmation.slice(0, 10),
    attention: lists.attention.slice(0, 10),
    inTransit: lists.inTransit.slice(0, 10),
  };
}

/** Incoming (not yet delivered) or history (delivered or cancelled). */
export async function consigneeShipments(ctx: ConsigneeCtx, tab: 'incoming' | 'history', q: string) {
  const term = q.trim();
  const trips = await prisma.trip.findMany({
    where: {
      ...mine(ctx),
      status: tab === 'incoming' ? { notIn: [...DONE, 'CANCELLED' as const] } : { in: [...DONE, 'CANCELLED' as const] },
      ...(term ? { number: { contains: term, mode: 'insensitive' } } : {}),
    },
    include: rowInclude,
    orderBy:
      tab === 'incoming' ? [{ eta: 'asc' }, { pickupDate: 'asc' }] : [{ deliveredAt: 'desc' }, { createdAt: 'desc' }],
    take: 200,
  });
  const atDrop = await reachedDrop(trips.map((t) => t.id));
  return trips.map((t) => consigneeShipmentRow(t, atDrop.has(t.id)));
}

export async function consigneeShipmentDetail(tripId: string, ctx: ConsigneeCtx) {
  const t = await myShipment(tripId, ctx);
  const [timeline, files, atDrop, consignee] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        tripId: t.id,
        action: {
          in: [
            'TRACK_LOADED',
            'TRACK_LOCATION',
            'TRACK_REACHED_DROP',
            'DELIVERED',
            'DELAY_NOTICE',
            'EXCEPTION_REPORTED',
            'EXCEPTION_RESOLVED',
            'CONSIGNEE_READY',
            'RECEIPT_CONFIRMED',
            'RECEIPT_REJECTED',
            'POD_RECEIVED',
          ],
        },
      },
      orderBy: { createdAt: 'asc' },
    }),
    listTripFiles(t.id, ['RECEIPT']),
    reachedDrop([t.id]),
    prisma.consignee.findUnique({ where: { id: ctx.consigneeId } }),
  ]);
  return consigneeShipmentView(t, timeline, files, atDrop.has(t.id), consignee);
}

/** "We are ready to receive": a timestamped note the driver and carrier can see. Optional step. */
export async function confirmReadiness(tripId: string, ctx: ConsigneeCtx, note: string | null) {
  const t = await myShipment(tripId, ctx);
  if (DONE.includes(t.status) || t.status === 'CANCELLED')
    throw conflict('WRONG_STATE', 'This shipment has already been delivered or cancelled.');
  await audit(ctx.actor.id, 'CONSIGNEE_READY', { note, by: ctx.actor.name }, { tripId: t.id });
  if (t.carrierId)
    await notifyCarrier(t.carrierId, {
      kind: 'CONSIGNEE_READY',
      tripId: t.id,
      title: `Consignee ready to receive ${t.number}`,
      body: note ?? undefined,
    });
  return consigneeShipmentDetail(t.id, ctx);
}

/**
 * The consignee's receipt: in full, partial (short), with damage or wrong goods, or rejected with a reason. Recorded
 * once; it does not change the trip status or approve the POD. A discrepancy or rejection is flagged to the shipper.
 */
export async function confirmReceipt(tripId: string, ctx: ConsigneeCtx, d: ReceiptInput) {
  const t = await myShipment(tripId, ctx);
  const atDrop = t.status === 'IN_TRANSIT' ? (await reachedDrop([t.id])).has(t.id) : true;
  const full = await prisma.trip.findUniqueOrThrow({
    where: { id: t.id },
    include: { materials: true, confirmation: true },
  });
  await recordReceipt(full, d, ctx.actor, false, atDrop);
  return consigneeShipmentDetail(t.id, ctx);
}

/** A photo or PDF for the receipt (shortage, damage, signed copy). Up to the trip's file limit. */
export async function addReceiptFile(
  tripId: string,
  ctx: ConsigneeCtx,
  f: NonNullable<ReturnType<typeof readTripFile>> | undefined,
) {
  const t = await myShipment(tripId, ctx);
  if (!f) throw new HttpError(400, 'VALIDATION_FAILED', 'Choose a photo or PDF.', { file: 'Choose a photo or PDF.' });
  if (!(RECEIPT_STATUSES as readonly string[]).includes(t.status))
    throw conflict('WRONG_STATE', 'You can add photos once the truck reaches you.');
  const row = await saveTripFile(t.id, t.shipperId, ctx.actor.id, 'RECEIPT', ctx.consigneeId, f);
  await audit(ctx.actor.id, 'RECEIPT_FILE_ADDED', { fileName: row.fileName }, { tripId: t.id });
  return consigneeShipmentDetail(t.id, ctx);
}

export async function consigneeProfile(ctx: ConsigneeCtx) {
  const c = await prisma.consignee.findUnique({
    where: { id: ctx.consigneeId },
    include: { shipper: { select: { name: true } } },
  });
  if (!c) throw notFound('Your consignee record no longer exists.');
  return {
    number: c.number,
    name: c.name,
    contactName: c.contactName,
    email: c.email,
    phone: c.phone,
    address: [c.line1, c.line2, c.city, c.state, c.postalCode].filter(Boolean).join(', ') || null,
    deliveryNotes: c.deliveryNotes,
    shipper: c.shipper.name,
    you: { name: ctx.actor.name },
  };
}
