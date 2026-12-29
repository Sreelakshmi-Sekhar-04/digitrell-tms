import { inr, isoDate } from '../../../utils/format.utils';
import { toNumber } from '../../../utils/number.utils';
import { counterOf } from '../../tender/carrier-quote.service';
import { toMaterialDtos } from '../../trips/material.mapper';
import { carrierState } from './load-state.mapper';
import type { ExtrasMap } from './load.types';
import type { CarrierTrip } from './load.service';

/** This carrier can still take the load: its offer or quote is open and nobody has won or cancelled it. */
const openFor = (t: CarrierTrip, quoteStatus?: string) => !t.carrierId && !t.cancelledAt && (quoteStatus === 'REQUESTED' || quoteStatus === 'QUOTED');

export function summary(t: CarrierTrip, carrierId: string, extras?: ExtrasMap) {
  const q = t.quotes.find((x) => x.carrierId === carrierId);
  const state = carrierState(t, carrierId, extras?.get(t.id));
  const mine = t.carrierId === carrierId;
  return {
    id: t.id,
    number: t.number,
    shipper: t.shipper.name,
    origin: t.pickupAddress?.city ?? t.lane?.origin ?? null,
    destination: t.dropAddress?.city ?? t.lane?.destination ?? null,
    pickupDate: isoDate(t.pickupDate),
    reportingAt: t.reportingAt ? t.reportingAt.toISOString() : null,
    // The shipper's delivery time: not money, but only for the carrier that has the load or an open offer or quote on it.
    expectedDeliveryAt: t.promisedEta && (mine || openFor(t, q?.status)) ? t.promisedEta.toISOString() : null,
    material: t.material,
    // Invoice numbers, values and line weights are the shipper's: only the carrier that won the load sees them (LR, e-way bill).
    materials: toMaterialDtos(t.materials).map((m) => (mine ? m : { ...m, weightKg: null, invoice: null, tax: undefined })),
    oversized: t.oversized,
    weightTonnes: t.weightKg != null ? toNumber(t.weightKg)! / 1000 : null,
    truckType: t.truckType,
    bodyType: t.bodyType,
    amount: mine ? toNumber(t.awardedAmount) : toNumber(q?.amount ?? null),
    respondBy: state.panel === 'offer' ? (q?.respondBy ?? null) : null,
    ...state,
  };
}

/** Only events this carrier may see: its own offer, its own trip from the award on. */
const VISIBLE: Record<string, (d: Record<string, unknown>) => string> = {
  TRUCK_CONFIRMED: (d) => `Truck ${d.truck} and driver ${d.driver} confirmed`,
  DOCUMENTS_ISSUED: (d) => `LR ${d.lr} and e-way bill issued`,
  EWB_GENERATED: (d) => `E-way bill ${d.number} generated for invoice ${d.invoice}`,
  EWB_RECOVERED: (d) => `E-way bill ${d.number} found and attached after a timeout`,
  EWB_FETCHED: (d) => `E-way bill ${d.number} fetched for invoice ${d.invoice}`,
  EWB_MANUAL_ENTERED: (d) => `E-way bill ${d.number} entered by hand`,
  EWB_VEHICLE_UPDATED: (d) => `E-way bill ${d.number}: vehicle changed to ${d.to}`,
  EWB_CANCELLED: (d) => `E-way bill ${d.number} cancelled`,
  EWB_VOIDED: (d) => `E-way bill ${d.number} marked void`,
  EWB_EXTENDED: (d) => `E-way bill ${d.number} extended`,
  EWB_EXPIRED: (d) => `E-way bill ${d.number} expired`,
  EWB_DATA_REQUESTED: () => 'Carrier asked for invoice details needed for the e-way bill',
  GOODS_INVOICE_UPDATED: () => 'Shipper updated invoice and tax details',
  EWB_CANCEL_DUE: () => 'Shipment cancelled: cancel the e-way bill within 24 hours',
  EWB_CONSOLIDATED: (d) => `Consolidated e-way bill ${d.number} generated`,
  EWB_REQUIREMENT_OVERRIDDEN: (d) => `Owner ${d.owner} issued LR ${d.lr} without a required e-way bill`,
  TRACK_REACHED_PICKUP: () => 'Driver reached pickup',
  TRACK_LOADED: () => 'Loaded; on the road',
  TRACK_LOCATION: (d) => `Location: ${d.location ?? 'shared'}`,
  TRACK_REACHED_DROP: () => 'Reached drop',
  DELIVERED: (d) => `Delivered: ${d.goodQty} good${Number(d.damagedQty) ? `, ${d.damagedQty} damaged` : ''}${Number(d.shortQty) ? `, ${d.shortQty} missing` : ''}`,
  DELIVERY_CODE_SENT: (d) => `Delivery code sent to the receiver (${d.to})`,
  DELIVERY_CODE_NOT_SENT: () => 'Delivery code could not be sent by SMS',
  DELIVERY_CONFIRMED_BY_SHIPPER: (d) => `Shipper confirmed receipt without the code: “${d.note}”`,
  DELIVERY_REFUSED: (d) => `Delivery refused: ${d.reason}`,
  DELIVERY_REATTEMPT: (d) =>
    d.decision === 'RETURN' ? 'Shipper decided: return the goods to the consignor' : 'Shipper decided: deliver again',
  DELIVERY_HELD: () => 'Shipper decided: hold the goods for now',

  POD_RECEIVED: () => 'POD photo received',
  POD_ACCEPTED: () => 'POD accepted',
  EXCEPTION_REPORTED: (d) => `Problem reported: ${d.description}`,
  FIX_PROPOSED: (d) => `Fix proposed: ${d.label}`,
  EXCEPTION_RESOLVED: () => 'Problem fixed; back on the road',
  INVOICE_RECEIVED: (d) => `Invoice ${d.invoice} sent: ${inr(Number(d.total))}`,
  INVOICE_APPROVED: (d) => `Shipper approved invoice ${d.invoice}`,
  INVOICE_QUERIED: (d) => `Shipper queried invoice ${d.invoice}`,
  PAYMENT_REMINDER: (d) => `Payment reminder sent for invoice ${d.invoice}`,
  POD_HARD_COPY_RECEIVED: () => 'Shipper received the POD hard copy',
  CLAIM_RAISED: (d) => `Claim ${d.claim} raised: ${inr(Number(d.amount))}`,
  CLAIM_ACCEPTED: (d) => `You accepted claim ${d.claim}`,
  CLAIM_DISPUTED: (d) => `You disputed claim ${d.claim}`,
  DELAY_NOTICE: (d) => `Delay: ${d.description}`,
  FIX_APPROVED: (d) => `Shipper approved the fix: ${d.label}`,
  FIX_REJECTED: (d) => `Shipper rejected the fix: ${d.label}`,
  INVOICE_PAID: (d) => `Paid ${inr(Number(d.total))}`,
  TRIP_CLOSED: () => 'Shipment closed',
  CANCELLED: () => 'Shipper cancelled the shipment',
  DRIVER_ADVANCE_GIVEN: (d) => `Advance of ${inr(Number(d.amount))} given to ${d.driver} (${d.mode})`,
  DRIVER_ADVANCE_REQUESTED: (d) => `Advance of ${inr(Number(d.amount))} to ${d.driver} sent for approval`,
  DRIVER_ADVANCE_APPROVED: (d) => `Advance of ${inr(Number(d.amount))} approved and paid`,
  DRIVER_ADVANCE_REJECTED: (d) => `Advance of ${inr(Number(d.amount))} rejected`,
  DRIVER_ADVANCE_CANCELLED: (d) => `Advance of ${inr(Number(d.amount))} cancelled`,
  DRIVER_ADVANCE_REVERSED: (d) => `Advance of ${inr(Number(d.amount))} reversed`,
};

/** The load's activity feed for this carrier, newest first, from the audit rows plus its own offer row. */
export function toActivity(
  t: CarrierTrip,
  carrierId: string,
  rows: { action: string; createdAt: Date; data: unknown }[],
) {
  const mine = t.carrierId === carrierId;
  const out: { at: Date; text: string }[] = [];
  for (const r of rows) {
    const d = (r.data ?? {}) as Record<string, unknown>;
    if (r.action === 'AWARDED') {
      if (mine) out.push({ at: r.createdAt, text: `Awarded to you at ${inr(Number(d.amount))}` });
      continue;
    }
    // Offer events are built below from this carrier's own quote row; shipper-side offer/approval events never show.
    if (r.action.startsWith('OFFER') || r.action === 'ACCEPTANCE_REJECTED') continue;
    if (r.action !== 'CANCELLED' && !mine) continue;
    const fn = VISIBLE[r.action];
    if (fn) out.push({ at: r.createdAt, text: fn(d) });
  }
  // This carrier's own offer timeline, from its own quote row (never other carriers').
  const q = t.quotes.find((x) => x.carrierId === carrierId);
  if (q?.offeredAt) {
    out.push({
      at: q.offeredAt,
      text: `Quote request received${q.amount != null && q.rateCardLineId ? ` at ${inr(Number(q.amount))}` : ''}`,
    });
    if (q.status === 'AWARDED')
      out.push({ at: q.quotedAt ?? q.offeredAt, text: 'You accepted the quote request and won it' });
    if (q.status === 'ACCEPTED' || q.status === 'REJECTED_BY_SHIPPER')
      out.push({ at: q.quotedAt ?? q.offeredAt, text: 'You accepted the quote request' }); // legacy rows
    if (q.status === 'REJECTED_BY_SHIPPER')
      out.push({ at: q.quotedAt ?? q.offeredAt, text: 'The shipper did not approve this shipment' });
    if (q.status === 'DECLINED')
      out.push({ at: q.quotedAt ?? q.offeredAt, text: `You passed${q.declineReason ? `: ${q.declineReason}` : ''}` });
    if (q.status === 'EXPIRED')
      out.push({
        at: q.respondBy ?? q.offeredAt,
        text: t.sourcingMode
          ? 'No answer in time; the request closed for you'
          : 'No answer in time; the offer moved to the next carrier',
      });
    if (q.status === 'QUOTED' || q.status === 'LOST')
      out.push({ at: q.quotedAt ?? q.offeredAt, text: `You sent a quote of ${inr(Number(q.amount))}` });
    if (q.status === 'LOST') out.push({ at: q.quotedAt ?? q.offeredAt, text: 'The shipper did not select your quote' });
    if (q.status === 'WITHDRAWN') out.push({ at: q.offeredAt, text: 'The shipper no longer needs this quote' });
  }
  return out.sort((a, b) => +b.at - +a.at);
}

/** The carrier's own submitted quote: only fields the carrier itself entered. */
export function myQuoteOf(q: CarrierTrip['quotes'][number]) {
  return {
    amount: toNumber(q.amount),
    includes: q.includes,
    truckTypeOffered: q.truckTypeOffered,
    canPickupAt: q.canPickupAt,
    validUntil: q.validUntil,
    transitDays: q.transitDays,
    note: q.note,
    quotedAt: q.quotedAt,
    counter: counterOf(q),
  };
}
