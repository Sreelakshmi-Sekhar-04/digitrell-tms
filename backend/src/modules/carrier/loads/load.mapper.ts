import { inr, isoDate } from '../../../utils/format.utils';
import { toNumber } from '../../../utils/number.utils';
import { carrierState } from './load-state.mapper';
import type { ExtrasMap } from './load.types';
import type { CarrierTrip } from './load.service';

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
    material: t.material,
    weightTonnes: t.weightKg != null ? toNumber(t.weightKg)! / 1000 : null,
    truckType: t.truckType,
    amount: mine ? toNumber(t.awardedAmount) : toNumber(q?.amount ?? null),
    respondBy: state.panel === 'offer' ? (q?.respondBy ?? null) : null,
    ...state,
  };
}

/** Only events this carrier may see: its own offer, its own trip from the award on. */
const VISIBLE: Record<string, (d: Record<string, unknown>) => string> = {
  TRUCK_CONFIRMED: (d) => `Truck ${d.truck} and driver ${d.driver} confirmed`,
  DOCUMENTS_ISSUED: (d) => `LR ${d.lr} and e-way bill issued`,
  TRACK_REACHED_PICKUP: () => 'Driver reached pickup',
  TRACK_LOADED: () => 'Loaded; on the road',
  TRACK_LOCATION: (d) => `Location: ${d.location ?? 'shared'}`,
  TRACK_REACHED_DROP: () => 'Reached drop',
  DELIVERED: (d) => `Delivered: ${d.goodQty} good, ${d.damagedQty} damaged`,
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
  TRIP_CLOSED: () => 'Trip closed',
  CANCELLED: () => 'Shipper cancelled the trip',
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
    out.push({ at: q.offeredAt, text: `Load offered to you${q.amount != null ? ` at ${inr(Number(q.amount))}` : ''}` });
    if (q.status === 'AWARDED') out.push({ at: q.quotedAt ?? q.offeredAt, text: 'You accepted the load and won it' });
    if (q.status === 'ACCEPTED' || q.status === 'REJECTED_BY_SHIPPER')
      out.push({ at: q.quotedAt ?? q.offeredAt, text: 'You accepted the load' }); // legacy rows
    if (q.status === 'REJECTED_BY_SHIPPER')
      out.push({ at: q.quotedAt ?? q.offeredAt, text: 'The shipper did not approve this load' });
    if (q.status === 'DECLINED')
      out.push({ at: q.quotedAt ?? q.offeredAt, text: `You passed${q.declineReason ? `: ${q.declineReason}` : ''}` });
    if (q.status === 'EXPIRED')
      out.push({ at: q.respondBy ?? q.offeredAt, text: 'No answer in time; the offer moved to the next carrier' });
  }
  return out.sort((a, b) => +b.at - +a.at);
}
