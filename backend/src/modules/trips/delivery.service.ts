import type { Response } from 'express';
import { prisma } from '../../lib/prisma';
import { storage } from '../../lib/storage';
import { markInsightsStale } from '../../lib/insight-records';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import { notifyCarrier, notifyShipper } from '../notifications/notification.service';
import { tellDriverTrip } from '../notifications/driver-notice';
import { loadTrip } from '../tender/tender.service';
import { deliveredTx } from '../billing/billing.service';
import { CLEARED, RESET_DELIVERY_CHECK, linkHash, reachedDropSinceAttempt } from './delivery-code.service';
import { auditWith, inTx, type After, type Db } from './trip.tx';
import type { ShipperActor } from './trip.types';
import {
  REFUSAL_CATEGORY_LABEL,
  REFUSAL_DECISION_LABEL,
  type REFUSAL_CATEGORIES,
  type REFUSAL_DECISIONS,
} from '../../constants/delivery.constants';

/**
 * What happens at the drop, beyond the delivery code (delivery-code.service.ts):
 * - the quantities received (good, damaged, missing) must add up to the packages booked;
 * - the consignee may confirm receipt themselves through the one-time link in the SMS, with remarks and photos;
 * - the consignee may refuse the delivery: the driver records why (with photos), the trip goes on hold with a
 *   REFUSED problem, nothing is delivered, and the shipper decides: deliver again, return to the consignor, or hold.
 * Photos are kept as FileUpload rows (ownerType TRIP_DELIVERY, docKey REFUSAL | CONSIGNEE | DELIVERY) and never replaced.
 */

const conflict = (code: string, message: string) => new HttpError(409, code, message);

export type Photo = { data: Buffer; ext: string; mimeType: string; fileName: string };
export type Quantities = { goodQty: number; damagedQty: number; shortQty: number };

/** The packages on the booking, or null when the booking has no material lines. */
export const bookedPackages = (materials: { packageQty: number }[]) =>
  materials.length ? materials.reduce((s, m) => s + m.packageQty, 0) : null;

/** Good + damaged + missing must equal the packages booked; something must have been received. */
export function checkQuantities(materials: { packageQty: number }[], q: Quantities) {
  const booked = bookedPackages(materials);
  if (q.goodQty + q.damagedQty <= 0)
    throw badRequest('Enter the units received.', {
      goodQty:
        'Enter the units received in good order, or the damaged ones. If nothing was accepted, record a refusal.',
    });
  if (booked != null && q.goodQty + q.damagedQty + q.shortQty !== booked)
    throw badRequest(`The units must add up to the ${booked} booked.`, {
      shortQty: `Good + damaged + missing must equal the ${booked} booked (now ${q.goodQty + q.damagedQty + q.shortQty}).`,
    });
}

/** Stores the photos and their rows. Files written before a failure are removed again. */
export async function savePhotos(
  db: Db,
  tripId: string,
  companyId: string,
  docKey: 'REFUSAL' | 'CONSIGNEE' | 'DELIVERY',
  photos: Photo[],
  by: string,
) {
  const keys: string[] = [];
  try {
    for (const p of photos) {
      const key = await storage.save(p.data, p.ext);
      keys.push(key);
      await db.fileUpload.create({
        data: {
          companyId,
          ownerType: 'TRIP_DELIVERY',
          ownerId: tripId,
          docKey,
          fileName: p.fileName.slice(0, 120),
          mimeType: p.mimeType,
          size: p.data.length,
          storageKey: key,
          uploadedById: by,
        },
      });
    }
  } catch (err) {
    await Promise.all(keys.map((k) => storage.delete(k)));
    throw err;
  }
}

/** The delivery photos of a trip (refusal, consignee, driver), oldest first. Callers check the trip is the company's. */
export async function deliveryPhotos(tripId: string) {
  const rows = await prisma.fileUpload.findMany({
    where: { ownerType: 'TRIP_DELIVERY', ownerId: tripId },
    orderBy: { createdAt: 'asc' },
    select: { id: true, docKey: true, fileName: true, mimeType: true, createdAt: true },
  });
  return rows.map((r) => ({ id: r.id, kind: r.docKey, fileName: r.fileName, mimeType: r.mimeType, at: r.createdAt }));
}

export async function sendDeliveryPhoto(res: Response, tripId: string, photoId: string) {
  const f = await prisma.fileUpload.findFirst({ where: { id: photoId, ownerType: 'TRIP_DELIVERY', ownerId: tripId } });
  if (!f) throw notFound('That photo no longer exists.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('The photo could not be found.');
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="${f.fileName.replace(/[^A-Za-z0-9._ -]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
}

// ---------- refusal ----------

export type RefusalInput = {
  category: (typeof REFUSAL_CATEGORIES)[number];
  reason: string;
  remarks: string | null;
  photos: Photo[];
};

/**
 * The consignee refuses the delivery (or to sign the LR). The trip goes on hold with an open REFUSED problem;
 * the code and link stop working; nothing is delivered, so no POD and no invoice. Only the shipper decides next.
 */
export async function recordRefusalTx(
  db: Db,
  tripId: string,
  carrierId: string,
  by: { id: string },
  d: RefusalInput,
): Promise<After> {
  const trip = await loadTrip(tripId, undefined, db);
  if (trip.carrierId !== carrierId)
    throw notFound('That shipment no longer exists, or it is not assigned to your company.');
  if (trip.status !== 'IN_TRANSIT')
    throw conflict('WRONG_STATE', 'A refusal is recorded while the truck is at the drop.');
  if (!(await reachedDropSinceAttempt(db, trip.id)))
    throw conflict('OUT_OF_ORDER', 'Record “Reached drop” before recording a refusal.');
  const label = REFUSAL_CATEGORY_LABEL[d.category];
  await db.tripException.create({
    data: {
      tripId: trip.id,
      kind: 'REFUSED',
      description: `${label}: ${d.reason}${d.remarks ? `. ${d.remarks}` : ''}`,
    },
  });
  await db.trip.update({
    where: { id: trip.id },
    data: { ...RESET_DELIVERY_CHECK, status: 'ON_HOLD', lastUpdateAt: new Date() },
  });
  if (d.photos.length) await savePhotos(db, trip.id, carrierId, 'REFUSAL', d.photos, by.id);
  return async (meta) => {
    markInsightsStale(trip.shipperId, trip.carrierId);
    await auditWith(meta)(
      by.id,
      'DELIVERY_REFUSED',
      { category: d.category, reason: d.reason, remarks: d.remarks, photos: d.photos.length },
      { tripId: trip.id },
    );
    const n = {
      kind: 'DELIVERY_REFUSED',
      tripId: trip.id,
      title: `${trip.number}: delivery refused (${label.toLowerCase()})`,
      body: d.reason,
    };
    await notifyShipper(trip.shipperId, { ...n, body: `${d.reason}. Decide: deliver again, return or hold.` });
    await notifyCarrier(trip.carrierId, { ...n, body: 'Wait at the drop for the shipper’s decision.' });
  };
}

export const recordRefusal = (tripId: string, carrierId: string, by: { id: string }, d: RefusalInput) =>
  inTx((db) => recordRefusalTx(db, tripId, carrierId, by, d));

/**
 * The shipper's decision on a refused delivery. REDELIVER and RETURN put the truck back on the road (a new
 * "Reached drop" sends a new code: to the consignee, or to the consignor on a return). HOLD records the decision
 * and keeps the trip on hold. Cancelling stays the usual Cancel action.
 */
export async function decideRefusal(
  tripId: string,
  shipperId: string,
  actor: ShipperActor,
  decision: (typeof REFUSAL_DECISIONS)[number],
  note: string | null,
) {
  await inTx(async (db) => {
    const trip = await loadTrip(tripId, shipperId, db);
    const ex = trip.exceptions.find((x) => x.kind === 'REFUSED' && x.status === 'OPEN');
    if (trip.status !== 'ON_HOLD' || !ex) throw conflict('WRONG_STATE', 'There is no refused delivery to decide on.');
    const now = new Date();
    const back = decision !== 'HOLD';
    await db.tripException.update({
      where: { id: ex.id },
      data: {
        status: back ? 'RESOLVED' : 'OPEN',
        resolvedAt: back ? now : null,
        decidedById: actor.id,
        decidedAt: now,
        decisionReason: `${REFUSAL_DECISION_LABEL[decision]}${note ? `: ${note}` : ''}`,
      },
    });
    if (back)
      await db.trip.update({
        where: { id: trip.id },
        data: {
          ...RESET_DELIVERY_CHECK,
          status: 'IN_TRANSIT',
          returnToConsignor: decision === 'RETURN',
          lastUpdateAt: now,
        },
      });
    return async (meta) => {
      const audit = auditWith(meta);
      await audit(actor.id, back ? 'DELIVERY_REATTEMPT' : 'DELIVERY_HELD', { decision, note }, { tripId: trip.id });
      await notifyCarrier(trip.carrierId, {
        kind: 'DELIVERY_DECISION',
        tripId: trip.id,
        title: `${trip.number}: ${REFUSAL_DECISION_LABEL[decision].toLowerCase()}`,
        body:
          decision === 'REDELIVER'
            ? `Deliver to the consignee again; record “Reached drop” when there.${note ? ` ${note}` : ''}`
            : decision === 'RETURN'
              ? `Take the goods back to the consignor; record “Reached drop” there.${note ? ` ${note}` : ''}`
              : (note ?? 'Hold the goods until the shipper says what to do.'),
      });
      // The decision only: the shipper's note stays between the two companies.
      await tellDriverTrip(trip.driverId, trip, 'DELIVERY_DECISION', REFUSAL_DECISION_LABEL[decision].toLowerCase());
    };
  });
}

// ---------- the consignee's link ----------

async function tripByLink(token: string, db: Db | typeof prisma = prisma) {
  const t = /^[A-Za-z0-9_-]{20,64}$/.test(token)
    ? await db.trip.findUnique({
        where: { deliveryLinkHash: linkHash(token) },
        include: {
          materials: { orderBy: { position: 'asc' } },
          pickupAddress: true,
          dropAddress: true,
          documents: true,
          shipper: { select: { name: true } },
          carrier: { select: { name: true } },
        },
      })
    : null;
  if (
    !t ||
    t.status !== 'IN_TRANSIT' ||
    t.deliveryCheckedAt ||
    !t.deliveryLinkExpiresAt ||
    t.deliveryLinkExpiresAt < new Date()
  )
    throw notFound('This delivery link has expired or was already used. Ask the driver for the delivery code instead.');
  return t;
}

/** What the consignee sees before confirming: who, what and how much. No prices or rates. */
export async function linkSummary(token: string) {
  const t = await tripByLink(token);
  const place = t.returnToConsignor ? t.pickupAddress : t.dropAddress;
  return {
    number: t.number,
    lrNumber: t.documents.find((d) => d.kind === 'LR' && !d.isVoid)?.number ?? null,
    shipper: t.shipper.name,
    carrier: t.carrier?.name ?? null,
    truckNumber: t.truckNumber,
    driverName: t.driverName,
    receiver: place ? { name: place.consigneeName ?? place.name, city: place.city } : null,
    returnToConsignor: t.returnToConsignor,
    materials: t.materials.map((m) => ({ name: m.name, packageQty: m.packageQty, packageUnit: m.packageUnit })),
    booked: bookedPackages(t.materials),
    expiresAt: t.deliveryLinkExpiresAt,
  };
}

export type LinkConfirmInput = Quantities & { remarks: string | null; photos: Photo[] };

/** The consignee confirms receipt through the link: delivered with their counts, remarks and photos. One use. */
export async function confirmByLink(token: string, d: LinkConfirmInput) {
  await inTx(async (db) => {
    const t = await tripByLink(token, db);
    if (!(await reachedDropSinceAttempt(db, t.id)))
      throw conflict('OUT_OF_ORDER', 'The driver has not recorded arriving yet. Try again once the truck is with you.');
    checkQuantities(t.materials, d);
    await db.trip.update({
      where: { id: t.id },
      data: { ...CLEARED, deliveryCheckedAt: new Date(), deliveryCheckedBy: 'CONSIGNEE_LINK' },
    });
    const after = await deliveredTx(
      db,
      t.id,
      {
        goodQty: d.goodQty,
        damagedQty: d.damagedQty,
        shortQty: d.shortQty,
        remarks: null,
        consigneeRemarks: d.remarks,
      },
      'consignee',
    );
    if (d.photos.length) await savePhotos(db, t.id, t.shipperId, 'CONSIGNEE', d.photos, 'consignee');
    const issues = d.damagedQty + d.shortQty > 0 || !!d.remarks;
    return async (meta) => {
      await after(meta);
      const n = {
        kind: 'DELIVERED',
        tripId: t.id,
        title: `${t.number}: the ${t.returnToConsignor ? 'consignor' : 'consignee'} confirmed receipt`,
        body: `${d.goodQty} good, ${d.damagedQty} damaged, ${d.shortQty} missing${d.remarks ? `. “${d.remarks}”` : ''}`,
      };
      await notifyShipper(t.shipperId, issues ? { ...n, title: `${n.title} with remarks` } : n);
      await notifyCarrier(t.carrierId, { ...n, body: `${n.body}. Upload the signed LR as the POD.` });
    };
  });
}
