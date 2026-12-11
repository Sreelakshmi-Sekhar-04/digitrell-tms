import type { DeliveryConfirmation, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import { RECEIPT_STATUSES } from '../../constants/portal.constants';
import { notifyCarrier, notifyShipper } from '../notifications/notification.service';
import { RECEIPT_LABEL } from './receipt.mapper';
import type { ReceiptInput } from './consignee-portal.validation';

/**
 * Recording the consignee's receipt, shared by the consignee portal (their own login) and the shipper
 * (on behalf of a consignee). The expected quantity is always the shipped packages, copied from the shipment:
 * a receipt never edits the trip. Receipt never approves the POD; that stays a separate shipper decision.
 */

const conflict = (code: string, message: string) => new HttpError(409, code, message);
const REACH = 'You can confirm receipt once the truck reaches the delivery location.';

/** What the shipment says was sent: total packages and a unit (the common one, else "packages"). */
export function expectedOf(materials: { packageQty: number; packageUnit: string }[]) {
  if (!materials.length) return { expectedQty: null, unit: null };
  const units = new Set(materials.map((m) => m.packageUnit));
  return {
    expectedQty: materials.reduce((s, m) => s + m.packageQty, 0),
    unit: units.size === 1 ? [...units][0] : 'packages',
  };
}

/** Checks the numbers fit the outcome and each other; returns the figures to store. Throws a 400 with field messages. */
export function checkReceiptNumbers(d: ReceiptInput, expectedQty: number | null) {
  const fail = (fields: Record<string, string>) => {
    throw badRequest('Please fix the highlighted fields.', fields);
  };
  const { outcome, damagedQty, wrongQty } = d;
  if (outcome === 'REJECTED') return { receivedQty: null as number | null, shortQty: 0, damagedQty: 0, wrongQty: 0 };
  let { receivedQty, shortQty } = d;
  if (expectedQty != null) {
    // One of received / short can be worked out from the other.
    if (receivedQty == null && shortQty == null) {
      receivedQty = expectedQty;
      shortQty = 0;
    } else if (receivedQty == null) receivedQty = expectedQty - (shortQty ?? 0);
    else if (shortQty == null) shortQty = Math.max(expectedQty - receivedQty, 0);
    if (receivedQty < 0) fail({ shortQty: `Short cannot be more than the ${expectedQty} shipped.` });
    if (receivedQty + (shortQty ?? 0) !== expectedQty)
      fail({ receivedQty: `Received and short must add up to the ${expectedQty} shipped.` });
  }
  const short = shortQty ?? 0;
  if (receivedQty != null && damagedQty + wrongQty > receivedQty)
    fail({ damagedQty: 'Damaged and wrong goods cannot be more than the units received.' });
  if (outcome === 'ACCEPTED' && (short || damagedQty || wrongQty))
    fail({ outcome: 'Received in full means nothing short, damaged or wrong. Choose another outcome.' });
  if (outcome === 'PARTIAL') {
    if (!short) fail({ shortQty: 'Enter how many units are short.' });
    if (damagedQty || wrongQty)
      fail({ outcome: 'Partial is for a shortage only. For damaged or wrong goods choose that outcome.' });
  }
  if (outcome === 'ACCEPTED_WITH_DISCREPANCY' && !damagedQty && !wrongQty)
    fail({ damagedQty: 'Enter how many units are damaged or wrong.' });
  return { receivedQty, shortQty: short, damagedQty, wrongQty };
}

type TripForReceipt = Prisma.TripGetPayload<{ include: { materials: true; confirmation: true } }>;

/** Writes the receipt, audits it and tells the shipper / carrier through the bell. */
export async function recordReceipt(
  t: TripForReceipt,
  d: ReceiptInput,
  by: { id: string; name: string },
  onBehalf: boolean,
  atDrop: boolean,
) {
  if (!t.consigneeId) throw conflict('NO_CONSIGNEE', 'Set the consignee on this shipment before recording a receipt.');
  if (t.confirmation) throw conflict('ALREADY_RECORDED', 'Receipt has already been recorded for this shipment.');
  if (!(RECEIPT_STATUSES as readonly string[]).includes(t.status) || (t.status === 'IN_TRANSIT' && !atDrop))
    throw conflict('WRONG_STATE', REACH);
  const { expectedQty, unit } = expectedOf(t.materials);
  const n = checkReceiptNumbers(d, expectedQty);
  const rejected = d.outcome === 'REJECTED';
  let row: DeliveryConfirmation;
  try {
    row = await prisma.deliveryConfirmation.create({
      data: {
        tripId: t.id,
        consigneeId: t.consigneeId,
        confirmedById: by.id,
        outcome: d.outcome,
        receivedAt: d.receivedAt,
        expectedQty,
        unit,
        ...n,
        remarks: d.remarks,
        rejectReason: rejected ? d.rejectReason : null,
        deliveryLocationId: t.dropAddressId,
        receiverName: d.receiverName,
        receiverContact: d.receiverContact,
        onBehalf,
        discrepancyStatus: d.outcome === 'ACCEPTED' ? null : 'OPEN',
      },
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002')
      throw conflict('ALREADY_RECORDED', 'Receipt has already been recorded for this shipment.');
    throw e;
  }
  await audit(
    by.id,
    rejected ? 'RECEIPT_REJECTED' : 'RECEIPT_CONFIRMED',
    {
      outcome: d.outcome,
      receivedAt: d.receivedAt.toISOString(),
      expectedQty,
      receivedQty: n.receivedQty,
      shortQty: n.shortQty,
      damagedQty: n.damagedQty,
      wrongQty: n.wrongQty,
      remarks: d.remarks,
      receiverName: d.receiverName,
      ...(rejected ? { reason: d.rejectReason } : {}),
      onBehalf,
      by: by.name,
    },
    { tripId: t.id },
  );
  const open = row.discrepancyStatus === 'OPEN';
  const note = {
    kind: open ? 'RECEIPT_DISCREPANCY' : 'RECEIPT_CONFIRMED',
    tripId: t.id,
    title: `${t.number}: consignee ${RECEIPT_LABEL[d.outcome].toLowerCase()}${onBehalf ? ' (recorded by the shipper)' : ''}`,
    body: rejected
      ? `Reason: ${d.rejectReason}`
      : open
        ? [
            n.shortQty && `${n.shortQty} short`,
            n.damagedQty && `${n.damagedQty} damaged`,
            n.wrongQty && `${n.wrongQty} wrong`,
            d.remarks,
          ]
            .filter(Boolean)
            .join(', ')
        : undefined,
  };
  // The shipper's own staff are told too when the consignee recorded it; the one who recorded it already knows.
  if (!onBehalf) await notifyShipper(t.shipperId, note);
  if (t.carrierId) await notifyCarrier(t.carrierId, note);
  return row;
}

/** Shipper settles an open discrepancy with a note (permission delivery.resolve_discrepancy, checked on the route). */
export async function resolveDiscrepancy(tripId: string, shipperId: string, byId: string, note: string) {
  const t = await prisma.trip.findFirst({ where: { id: tripId, shipperId }, include: { confirmation: true } });
  if (!t) throw notFound('That shipment no longer exists.');
  if (!t.confirmation) throw conflict('NO_RECEIPT', 'No receipt has been recorded for this shipment.');
  const done = await prisma.deliveryConfirmation.updateMany({
    where: { id: t.confirmation.id, discrepancyStatus: 'OPEN' },
    data: { discrepancyStatus: 'RESOLVED', resolvedById: byId, resolvedAt: new Date(), resolutionNote: note },
  });
  if (!done.count) throw conflict('NOTHING_OPEN', 'There is no open discrepancy on this shipment.');
  await audit(byId, 'RECEIPT_DISCREPANCY_RESOLVED', {}, { tripId: t.id, reason: note });
  if (t.carrierId)
    await notifyCarrier(t.carrierId, {
      kind: 'RECEIPT_RESOLVED',
      tripId: t.id,
      title: `${t.number}: receipt discrepancy resolved`,
    });
}
