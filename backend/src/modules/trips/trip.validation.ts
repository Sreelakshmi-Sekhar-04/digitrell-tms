import { deliveryText, parseDeliveryAt } from './delivery-time';
import { Validator } from '../../validation/validator';
import { DAY_MS } from '../../constants/time.constants';
import { istToday } from '../../utils/date.utils';
import { MAX_DAYS_AHEAD } from './booking.constants';
import { invoiceNumbers, parseMaterials, readFlag } from './booking.validation';
import { parseInvoiceHeaders } from './invoice.validation';
import { CANCEL_REASONS, type BookingEdit } from './exception.service';

export interface TripListQuery {
  tab: string;
  q: string;
  laneId: string;
  days: number;
  page: number;
  /** Optional Home view (see trips/trip-attention.ts). */
  view?: string;
  /** Column to order by; newest booking first when left out or unknown. */
  sort?: TripSort;
  dir?: 'asc' | 'desc';
}

export const TRIP_SORTS = ['booked', 'pickup', 'status', 'amount'] as const;
export type TripSort = (typeof TRIP_SORTS)[number];

/** The Trips list's query string: tab, search text, lane, "last N days", page, an optional Home view and sort. */
export function parseTripListQuery(query: Record<string, unknown>): TripListQuery {
  return {
    tab: String(query.tab ?? 'all'),
    q: String(query.q ?? '').trim(),
    laneId: String(query.laneId ?? ''),
    days: Number(query.days ?? 0),
    page: Math.max(1, Number(query.page ?? 1) || 1),
    view: String(query.view ?? ''),
    sort: TRIP_SORTS.find((x) => x === query.sort),
    dir: query.dir === 'asc' ? 'asc' : 'desc',
  };
}

export function parseClaim(body: Record<string, unknown>) {
  const v = new Validator(body);
  const kind = v.oneOf('kind', 'damage or shortage', ['DAMAGE', 'SHORTAGE'] as const);
  const qty = v.int('qty', 'the number of units', 1, 100000);
  const unitValue = v.money('unitValue', 'the value of one unit', { required: true });
  const description = v.text('description', 'what is wrong', { required: true, max: 200 });
  v.done();
  return { kind: kind!, qty: qty!, unitValue: unitValue!, description: description! };
}

export function parseInvoiceQuery(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'what is wrong with the invoice', { required: true, max: 200 });
  v.done();
  return reason!;
}

export function parsePayment(body: Record<string, unknown>) {
  const v = new Validator(body);
  const mode = v.oneOf('mode', 'how you paid', ['UPI', 'BANK'] as const);
  const reference = v.text('reference', 'the UPI or bank reference', { required: true, max: 40 });
  v.done();
  return { mode: mode!, reference: reference! };
}

export function parseCancel(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.oneOf('reason', 'a reason', CANCEL_REASONS);
  const note = v.text('note', 'a note', { max: 200 });
  if (reason === 'OTHER' && !note) v.fail('note', 'Say what the reason is.');
  v.done();
  return { reason: reason!, note };
}

/** Edit form: only the fields present are changed. */
export function parseBookingEdit(body: Record<string, unknown>): BookingEdit {
  const v = new Validator(body);
  const edit: BookingEdit = {};
  const today = istToday();
  if (v.has('pickupDate')) {
    const d = v.text('pickupDate', 'the pickup date', { required: true });
    if (d && (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))))
      v.fail('pickupDate', 'Choose a valid date.');
    else if (d && d < today) v.fail('pickupDate', 'Pickup date cannot be in the past.');
    else if (d && Date.parse(d) - Date.parse(today) > MAX_DAYS_AHEAD * DAY_MS)
      v.fail('pickupDate', `Book at most ${MAX_DAYS_AHEAD} days ahead.`);
    else if (d) edit.pickupDate = d;
  }
  if (v.has('expectedDeliveryAt')) {
    const raw = v.text('expectedDeliveryAt', 'the expected delivery time', { required: true });
    const at = parseDeliveryAt(v, raw);
    if (at) edit.expectedDeliveryAt = deliveryText(at);
  }
  if (v.has('weightTonnes')) {
    const w = Number(String(body.weightTonnes).replace(',', '.'));
    if (!Number.isFinite(w) || w <= 0 || w > 60) v.fail('weightTonnes', 'Weight must be between 0.1 and 60 tonnes.');
    else edit.weightTonnes = w;
  }
  if (v.has('oversized')) edit.oversized = readFlag(body.oversized);
  if (v.has('materials')) edit.materials = parseMaterials(v, body, edit.oversized ?? false);
  if (v.has('invoices'))
    edit.invoices = parseInvoiceHeaders(v, body, edit.materials ? invoiceNumbers(edit.materials) : null);
  if (v.has('receiverContact')) edit.receiverContact = v.text('receiverContact', 'the receiver contact', { max: 80 });
  if (v.has('reference')) edit.reference = v.text('reference', 'your reference', { max: 40 });
  if (v.has('notes')) edit.notes = v.text('notes', 'notes', { max: 200 });
  v.done();
  return edit;
}

export function parseExtend(body: Record<string, unknown>) {
  const v = new Validator(body);
  const hours = v.int('hours', 'the extra hours', 1, 24);
  v.done();
  return hours!;
}

export function parseFixRejection(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'why', { max: 200 });
  v.done();
  return reason;
}

/** Broadcast now: optional quote window in hours. */
export function parseBroadcast(body: Record<string, unknown>): number | undefined {
  const v = new Validator(body);
  const hours = body.hours == null || body.hours === '' ? undefined : (v.int('hours', 'the quote window in hours', 1, 72) ?? undefined);
  v.done();
  return hours;
}

/** Award a quote: which quote, and an optional reason for the audit trail. */
export function parseAward(body: Record<string, unknown>) {
  const v = new Validator(body);
  const quoteId = v.text('quoteId', 'the quote to award', { required: true });
  const reason = v.text('reason', 'the reason', { max: 200 });
  v.done();
  return { quoteId: quoteId!, reason };
}
