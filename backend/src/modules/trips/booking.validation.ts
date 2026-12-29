import { Validator } from '../../validation/validator';
import { PACKAGE_UNITS, DIMENSION_UNITS } from '../../constants/master.constants';
import { DELIVERY_TYPES, FREIGHT_TERMS, RISK_TYPES } from '../../constants/lr.constants';
import { bodyTypeNames, truckTypeNames } from '../masters/vehicle-type.service';
import { DAY_MS } from '../../constants/time.constants';
import { istToday } from '../../utils/date.utils';
import { MAX_DIMENSION, MAX_MATERIALS, MAX_MATERIAL_NAME, MAX_PACKAGE_QTY, MIN_PACKAGE_QTY } from './trip.constants';
import type { MaterialInput } from './material.mapper';
import { MAX_DAYS_AHEAD } from './booking.constants';
import { parseInvoiceHeaders, readTaxFields } from './invoice.validation';

/** Options for reading a booking. */
export interface BookingReadOptions {
  /** The booking form must give a reporting time; bulk upload has no such column, so there it stays optional. */
  reportingRequired?: boolean;
  /** Read sourcingMode, carrierIds, quoteWindowHours and budget (the booking form); bulk upload leaves them out. */
  sourcing?: boolean;
}

/**
 * Reads and checks the booking form's own fields (no database). Address and contract checks
 * happen in the service, which then calls `v.done()`.
 */
export function parseBookingFields(v: Validator, body: Record<string, unknown>, opts: BookingReadOptions = {}) {
  const pickupAddressId = v.text('pickupAddressId', 'the pickup address', { required: true });
  const dropAddressId = v.text('dropAddressId', 'the drop address', { required: true });
  const pickupDate = v.text('pickupDate', 'the pickup date', { required: true });
  const truckType = v.oneOf('truckType', 'truck type', truckTypeNames());
  const bodyType = v.oneOf('bodyType', 'body type', bodyTypeNames(), { required: false });
  const oversized = readFlag(body.oversized);
  const materials = parseMaterials(v, body, oversized);
  const invoices = parseInvoiceHeaders(v, body, invoiceNumbers(materials));
  const weightRaw = body.weightTonnes;
  const weight = typeof weightRaw === 'number' ? weightRaw : Number(String(weightRaw ?? '').replace(',', '.'));
  if (weightRaw == null || weightRaw === '' || !Number.isFinite(weight))
    v.fail('weightTonnes', 'Enter the weight in tonnes, e.g. 14.');
  else if (weight <= 0 || weight > MAX_WEIGHT_TONNES)
    v.fail('weightTonnes', 'Weight must be between 0.1 and 60 tonnes.');
  const lineKg = materials.reduce((sum, m) => sum + (m.weightKg ?? 0), 0);
  if (lineKg && Number.isFinite(weight) && lineKg > Math.round(weight * 1000) + 0.5)
    v.fail(
      'weightTonnes',
      `The material weights add up to ${lineKg.toLocaleString('en-IN')} kg, more than the total weight. Correct one of them.`,
    );
  const deliveryType = v.oneOf('deliveryType', 'door or godown delivery', DELIVERY_TYPES, { required: false });
  const freightTerms = v.oneOf('freightTerms', 'the freight terms', FREIGHT_TERMS, { required: false });
  const riskType = v.oneOf('riskType', "owner's or carrier's risk", RISK_TYPES, { required: false });
  const insuranceNote = v.text('insuranceNote', 'the insurance details', { max: 120 });
  const receiverContact = v.text('receiverContact', 'the receiver contact', { max: 80 });
  const reference = v.text('reference', 'your reference', { max: 40 });
  const notes = v.text('notes', 'notes', { max: 200 });
  const deliveryOrderNo = v.text('deliveryOrderNo', 'the delivery order number', { max: 40 });
  const reportingRaw = v.text('reportingAt', 'the reporting time', { required: opts.reportingRequired });
  const deliveryRaw = v.text('expectedDeliveryAt', 'the expected delivery time');
  return {
    pickupAddressId,
    dropAddressId,
    pickupDate,
    truckType,
    bodyType,
    materials,
    invoices,
    oversized,
    weight,
    deliveryType,
    freightTerms,
    riskType,
    insuranceNote,
    receiverContact,
    reference,
    notes,
    deliveryOrderNo,
    reportingRaw,
    deliveryRaw,
  };
}

/** The heaviest cargo a booking accepts, in tonnes (the booking page checks the same limit). */
export const MAX_WEIGHT_TONNES = 60;

/** Pickup date rules: a real date, not in the past, at most MAX_DAYS_AHEAD days ahead. */
export function checkPickupDate(v: Validator, pickupDate: string | null) {
  if (!pickupDate) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pickupDate) || Number.isNaN(Date.parse(pickupDate)))
    v.fail('pickupDate', 'Choose a valid date.');
  else if (pickupDate < istToday()) v.fail('pickupDate', 'Pickup date cannot be in the past.');
  else if (Date.parse(pickupDate) - Date.parse(istToday()) > MAX_DAYS_AHEAD * DAY_MS)
    v.fail('pickupDate', `Book at most ${MAX_DAYS_AHEAD} days ahead.`);
}

/** Reporting time: date and time (India) the truck must be at the plant. */
export function parseReportingAt(v: Validator, reportingRaw: string | null): Date | null {
  if (!reportingRaw) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(reportingRaw) || Number.isNaN(Date.parse(`${reportingRaw}:00+05:30`))) {
    v.fail('reportingAt', 'Choose the date and time the truck must be at the plant.');
    return null;
  }
  const reportingAt = new Date(`${reportingRaw}:00+05:30`);
  if (reportingAt.getTime() < Date.now()) v.fail('reportingAt', 'Reporting time cannot be in the past.');
  return reportingAt;
}

/** True for `true`, "true", "yes", "y", "1" (JSON body or a bulk-upload cell). */
export const readFlag = (x: unknown) => x === true || /^(true|yes|y|1)$/i.test(String(x ?? '').trim());

const isBlank = (x: unknown) => x == null || String(x).trim() === '';

/** A positive dimension with at most 2 decimals, or null with the field error set. */
function readDimension(v: Validator, key: string, label: string, raw: unknown, unit: string | null): number | null {
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
  const max = MAX_DIMENSION[unit ?? 'cm'];
  if (!Number.isFinite(n) || n <= 0) {
    v.fail(key, `Enter the ${label} as a number above 0.`);
    return null;
  }
  if (unit && n > max) {
    v.fail(key, `The ${label} looks too large: keep it under ${max} ${unit} per package.`);
    return null;
  }
  return Math.round(n * 100) / 100;
}

/**
 * Reads `body.materials`: one cargo line per material with package count, package unit and
 * optional per-package dimensions. Field errors are keyed `materials.<index>.<field>`.
 * When the cargo is oversized, every line needs length, width, height and unit.
 */
export function parseMaterials(v: Validator, body: Record<string, unknown>, oversized: boolean): MaterialInput[] {
  const list = body.materials;
  if (!Array.isArray(list) || list.length === 0) {
    v.fail('materials', 'Add at least one material.');
    return [];
  }
  if (list.length > MAX_MATERIALS) {
    v.fail('materials', `Add at most ${MAX_MATERIALS} materials. Put the rest in notes.`);
    return [];
  }
  const out: MaterialInput[] = [];
  const seen = new Map<string, number>();
  list.forEach((item, i) => {
    const m = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const k = (f: string) => `materials.${i}.${f}`;
    const name = String(m.name ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    if (!name) v.fail(k('name'), 'Enter the material name.');
    else if (name.length > MAX_MATERIAL_NAME)
      v.fail(k('name'), `Keep the material name under ${MAX_MATERIAL_NAME} characters.`);
    else if (seen.has(name.toLowerCase()))
      v.fail(k('name'), 'This material is already listed. Change its quantity instead.');
    else seen.set(name.toLowerCase(), i);

    let packageQty = 0;
    const q = typeof m.packageQty === 'number' ? m.packageQty : Number(String(m.packageQty ?? '').replace(/,/g, ''));
    if (isBlank(m.packageQty)) v.fail(k('packageQty'), 'Enter how many packages.');
    else if (!Number.isInteger(q) || q < MIN_PACKAGE_QTY || q > MAX_PACKAGE_QTY)
      v.fail(
        k('packageQty'),
        `Enter a whole number from ${MIN_PACKAGE_QTY} to ${MAX_PACKAGE_QTY.toLocaleString('en-IN')}.`,
      );
    else packageQty = q;

    const unitRaw = String(m.packageUnit ?? '').trim();
    let packageUnit = '';
    if (!unitRaw) v.fail(k('packageUnit'), 'Choose the package unit.');
    else if (!(PACKAGE_UNITS as readonly string[]).includes(unitRaw))
      v.fail(k('packageUnit'), 'Choose a valid package unit.');
    else packageUnit = unitRaw;

    const d = (m.dimensions && typeof m.dimensions === 'object' ? m.dimensions : {}) as Record<string, unknown>;
    const parts = { length: d.length, width: d.width, height: d.height, unit: d.unit };
    const any = Object.values(parts).some((x) => !isBlank(x));
    let length: number | null = null;
    let width: number | null = null;
    let height: number | null = null;
    let dimUnit: string | null = null;
    if (any || oversized) {
      const unitOk = !isBlank(parts.unit) && (DIMENSION_UNITS as readonly string[]).includes(String(parts.unit));
      if (isBlank(parts.unit)) v.fail(k('dimUnit'), 'Choose the dimension unit.');
      else if (!unitOk) v.fail(k('dimUnit'), 'Choose cm, m or ft.');
      const unit = unitOk ? String(parts.unit) : null;
      const dims: [string, string, unknown][] = [
        ['length', 'length', parts.length],
        ['width', 'width', parts.width],
        ['height', 'height', parts.height],
      ];
      const read = dims.map(([f, label, raw]) => {
        if (isBlank(raw)) {
          v.fail(k(f), `Enter the ${label}.`);
          return null;
        }
        return readDimension(v, k(f), label, raw, unit);
      });
      [length, width, height] = read;
      if (unit && length != null && width != null && height != null) dimUnit = unit;
      else {
        length = width = height = null;
      }
    }
    out.push({ name, packageQty, packageUnit, length, width, height, dimUnit, ...readLrLine(v, m, k) });
  });
  return out;
}

/** Most an invoice value on one line may be (₹). */
const MAX_INVOICE_VALUE = 10_000_000_000;

/**
 * The optional LR / e-way bill fields of one cargo line: actual weight (kg), the shipper's invoice number,
 * date and value (a date or value needs the invoice number), and the HSN and tax fields.
 */
function readLrLine(v: Validator, m: Record<string, unknown>, k: (f: string) => string) {
  let weightKg: number | null = null;
  if (!isBlank(m.weightKg)) {
    const n = typeof m.weightKg === 'number' ? m.weightKg : Number(String(m.weightKg).replace(/,/g, ''));
    if (!Number.isFinite(n) || n <= 0 || n > MAX_WEIGHT_TONNES * 1000)
      v.fail(
        k('weightKg'),
        `Enter the weight in kg, above 0 and at most ${(MAX_WEIGHT_TONNES * 1000).toLocaleString('en-IN')}.`,
      );
    else weightKg = Math.round(n * 100) / 100;
  }
  const inv = (m.invoice && typeof m.invoice === 'object' ? m.invoice : {}) as Record<string, unknown>;
  const invoiceNo =
    String(inv.number ?? '')
      .trim()
      .replace(/\s+/g, ' ') || null;
  if (invoiceNo && (invoiceNo.length > 30 || !/^[A-Za-z0-9/\-. ]+$/.test(invoiceNo)))
    v.fail(k('invoiceNo'), 'Use up to 30 letters, digits, /, - or . for the invoice number.');
  let invoiceDate: string | null = null;
  if (!isBlank(inv.date)) {
    const d = String(inv.date).trim();
    const max = new Date(Date.parse(istToday()) + MAX_DAYS_AHEAD * DAY_MS).toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))
      v.fail(k('invoiceDate'), 'Choose a valid invoice date.');
    else if (d > max) v.fail(k('invoiceDate'), 'The invoice date is too far ahead.');
    else if (d < '2000-01-01') v.fail(k('invoiceDate'), 'Check the invoice date.');
    else invoiceDate = d;
  }
  let invoiceValue: number | null = null;
  if (!isBlank(inv.value)) {
    const n = typeof inv.value === 'number' ? inv.value : Number(String(inv.value).replace(/[,₹\s]/g, ''));
    if (!Number.isFinite(n) || n <= 0 || n > MAX_INVOICE_VALUE)
      v.fail(k('invoiceValue'), 'Enter the invoice value in rupees, above 0.');
    else invoiceValue = Math.round(n * 100) / 100;
  }
  if (!invoiceNo && (!isBlank(inv.date) || !isBlank(inv.value))) v.fail(k('invoiceNo'), 'Enter the invoice number.');
  return { weightKg, invoiceNo, invoiceDate, invoiceValue, ...readTaxFields(v, m, k) };
}

/** The distinct invoice numbers the cargo lines carry. */
export const invoiceNumbers = (list: MaterialInput[]) => [
  ...new Set(list.map((m) => m.invoiceNo).filter((n): n is string => !!n)),
];

/** Longest quote window a shipper may set for a broadcast, in hours. */
export const MAX_QUOTE_WINDOW_HOURS = 72;

/**
 * Sourcing fields of the booking form: mode (absent = one-by-one waterfall, kept for older callers),
 * the one chosen carrier for CONTRACT, the carrier response time (both modes), and the optional budget (₹).
 * Whether carrierIds belong to the contract list is checked in the service.
 */
export function parseSourcing(v: Validator, body: Record<string, unknown>) {
  const sourcingMode = v.oneOf('sourcingMode', 'how to find a carrier', ['CONTRACT', 'BROADCAST'] as const, {
    required: false,
  });
  let carrierIds: string[] = [];
  if (sourcingMode === 'CONTRACT') {
    const raw = body.carrierIds;
    // A contract enquiry goes to one carrier only.
    const ids = Array.isArray(raw) && raw.every((x) => typeof x === 'string' && x) ? [...new Set(raw as string[])] : [];
    if (!ids.length) v.fail('carrierIds', 'Choose the carrier to offer the load to.');
    else if (ids.length > 1) v.fail('carrierIds', 'Choose one carrier: a contract enquiry goes to one carrier only.');
    else carrierIds = ids;
  }
  let quoteWindowHours: number | null = null;
  if (body.quoteWindowHours != null && body.quoteWindowHours !== '')
    quoteWindowHours = v.int('quoteWindowHours', 'the quote window in hours', 1, MAX_QUOTE_WINDOW_HOURS);
  const budget = v.money('budget', 'the budget');
  return { sourcingMode, carrierIds, quoteWindowHours, budget };
}
