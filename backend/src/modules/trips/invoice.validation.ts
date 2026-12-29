import type { Validator } from '../../validation/validator';
import {
  EWB_DOC_TYPES,
  EWB_GST_RATES,
  EWB_SUB_SUPPLY_TYPES,
  EWB_SUPPLY_TYPES,
  EWB_TRANSACTION_TYPES,
  EWB_UQC,
} from '../../constants/eway.constants';
import { DAY_MS } from '../../constants/time.constants';
import { istToday } from '../../utils/date.utils';
import { MAX_DAYS_AHEAD } from './booking.constants';

/*
 * Goods-invoice and tax fields for the e-way bill (docs/carrier/eway-bill-design.md §1, §4). All optional at
 * booking: the carrier asks for what is missing when it generates the e-way bill.
 */

const isBlank = (x: unknown) => x == null || String(x).trim() === '';
const num = (x: unknown) => (typeof x === 'number' ? x : Number(String(x).replace(/[,₹%\s]/g, '')));
const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** The tax fields of one cargo line. Amounts are null when not entered (the service computes them). */
export interface TaxFields {
  hsnCode: string | null;
  uqc: string | null;
  quantity: number | null;
  taxableValue: number | null;
  cgstRate: number | null;
  sgstRate: number | null;
  igstRate: number | null;
  cessRate: number | null;
  cgstAmount: number | null;
  sgstAmount: number | null;
  igstAmount: number | null;
  cessAmount: number | null;
}

export const NO_TAX: TaxFields = {
  hsnCode: null,
  uqc: null,
  quantity: null,
  taxableValue: null,
  cgstRate: null,
  sgstRate: null,
  igstRate: null,
  cessRate: null,
  cgstAmount: null,
  sgstAmount: null,
  igstAmount: null,
  cessAmount: null,
};

/** Tax amount for a taxable value and a rate, to 2 decimals. */
export const taxAmount = (taxable: number, rate: number) => round((taxable * rate) / 100, 2);

const MAX_AMOUNT = 10_000_000_000;
const TAX_PARTS = ['cgst', 'sgst', 'igst', 'cess'] as const;
const PART_LABEL = { cgst: 'CGST', sgst: 'SGST', igst: 'IGST', cess: 'cess' } as const;
const UQC_CODES = EWB_UQC.map((u) => u.code) as string[];

/** CGST and SGST are half of the slab rate, so a half-slab rate is also accepted for those two. */
const rateOk = (part: (typeof TAX_PARTS)[number], n: number) => {
  if (part === 'cess') return n >= 0 && n <= 100;
  const list = EWB_GST_RATES as readonly number[];
  return list.includes(n) || (part !== 'igst' && list.includes(n * 2));
};

/** Reads the tax fields of a line (`m` is the raw object; `k` builds the field key for errors). */
export function readTaxFields(v: Validator, m: Record<string, unknown>, k: (f: string) => string): TaxFields {
  const t: TaxFields = { ...NO_TAX };
  if (!isBlank(m.hsnCode)) {
    const s = String(m.hsnCode).trim();
    if (!/^\d{4,8}$/.test(s)) v.fail(k('hsnCode'), 'Enter the HSN code as 4 to 8 digits.');
    else t.hsnCode = s;
  }
  if (!isBlank(m.uqc)) {
    const s = String(m.uqc).trim().toUpperCase();
    if (!UQC_CODES.includes(s)) v.fail(k('uqc'), 'Choose a unit from the list.');
    else t.uqc = s;
  }
  if (!isBlank(m.quantity)) {
    const n = num(m.quantity);
    if (!Number.isFinite(n) || n <= 0 || n > 1e9) v.fail(k('quantity'), 'Enter the quantity as a number above 0.');
    else t.quantity = round(n, 3);
  }
  if (!isBlank(m.taxableValue)) {
    const n = num(m.taxableValue);
    if (!Number.isFinite(n) || n <= 0 || n > MAX_AMOUNT)
      v.fail(k('taxableValue'), 'Enter the taxable value in rupees, above 0.');
    else t.taxableValue = round(n, 2);
  }
  for (const p of TAX_PARTS) {
    const rk = `${p}Rate` as const;
    if (isBlank(m[rk])) continue;
    const n = num(m[rk]);
    if (!Number.isFinite(n) || !rateOk(p, n))
      v.fail(
        k(rk),
        p === 'cess' ? 'Enter the cess rate between 0 and 100.' : `Choose the ${PART_LABEL[p]} rate from the list.`,
      );
    else t[rk] = round(n, 2);
  }
  if ((t.igstRate ?? 0) > 0 && ((t.cgstRate ?? 0) > 0 || (t.sgstRate ?? 0) > 0))
    v.fail(k('igstRate'), 'Use CGST and SGST, or IGST, not both.');
  for (const p of TAX_PARTS) {
    const ak = `${p}Amount` as const;
    if (isBlank(m[ak])) continue;
    const n = num(m[ak]);
    if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) {
      v.fail(k(ak), `Enter the ${PART_LABEL[p]} amount in rupees.`);
      continue;
    }
    const rate = t[`${p}Rate` as const];
    if (t.taxableValue != null && rate != null && Math.abs(n - taxAmount(t.taxableValue, rate)) > 1)
      v.fail(
        k(ak),
        `The ${PART_LABEL[p]} amount should be about ₹${taxAmount(t.taxableValue, rate).toLocaleString('en-IN')} (taxable value × rate). Correct it or leave it empty.`,
      );
    else t[ak] = round(n, 2);
  }
  return t;
}

/** Fills each empty tax amount from taxable value and rate (the entered ones are kept). */
export function withTaxAmounts<T extends Partial<TaxFields>>(m: T): T {
  const out = { ...m };
  if (m.taxableValue == null) return out;
  for (const p of TAX_PARTS) {
    const rate = m[`${p}Rate` as const];
    if (out[`${p}Amount` as const] == null && rate != null) (out as TaxFields)[`${p}Amount` as const] = taxAmount(m.taxableValue, rate);
  }
  return out;
}

/** Header fields of a goods invoice. Everything but the number is optional. */
export interface InvoiceHeaderInput {
  number: string;
  date?: string | null;
  value?: number | null;
  otherValue?: number | null;
  docType?: string | null;
  supplyType?: string | null;
  subSupplyType?: string | null;
  transactionType?: string | null;
  fromGstin?: string | null;
  toGstin?: string | null;
}

export const invoiceKey = (number: string) => number.trim().toLowerCase();

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * Reads the header fields of one invoice. `present` tells which keys the caller sent, so a PATCH changes
 * only those (a key given as empty clears it).
 */
export function readInvoiceHeader(v: Validator, h: Record<string, unknown>, k: (f: string) => string) {
  const out: Omit<InvoiceHeaderInput, 'number'> = {};
  const has = (f: string) => Object.prototype.hasOwnProperty.call(h, f);
  if (has('date')) {
    out.date = null;
    if (!isBlank(h.date)) {
      const d = String(h.date).trim();
      const max = new Date(Date.parse(istToday()) + MAX_DAYS_AHEAD * DAY_MS).toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) v.fail(k('date'), 'Choose a valid invoice date.');
      else if (d > max) v.fail(k('date'), 'The invoice date is too far ahead.');
      else if (d < '2000-01-01') v.fail(k('date'), 'Check the invoice date.');
      else out.date = d;
    }
  }
  for (const [f, label, min] of [
    ['value', 'the invoice value', 0.01],
    ['otherValue', 'the other charges', 0],
  ] as const) {
    if (!has(f)) continue;
    out[f] = null;
    if (isBlank(h[f])) continue;
    const n = num(h[f]);
    if (!Number.isFinite(n) || n < min || (min > 0 && n <= 0) || n > MAX_AMOUNT)
      v.fail(k(f), `Enter ${label} in rupees${min > 0 ? ', above 0' : ''}.`);
    else out[f] = round(n, 2);
  }
  const pick = (f: 'docType' | 'supplyType' | 'subSupplyType' | 'transactionType', list: readonly { code: string }[], label: string) => {
    if (!has(f)) return;
    out[f] = null;
    if (isBlank(h[f])) return;
    const s = String(h[f]).trim().toUpperCase();
    if (!list.some((x) => x.code === s)) v.fail(k(f), `Choose ${label} from the list.`);
    else out[f] = s;
  };
  pick('docType', EWB_DOC_TYPES, 'the document type');
  pick('supplyType', EWB_SUPPLY_TYPES, 'the supply type');
  pick('subSupplyType', EWB_SUB_SUPPLY_TYPES, 'the sub-type');
  pick('transactionType', EWB_TRANSACTION_TYPES, 'the transaction type');
  for (const f of ['fromGstin', 'toGstin'] as const) {
    if (!has(f)) continue;
    out[f] = null;
    if (isBlank(h[f])) continue;
    const s = String(h[f]).trim().toUpperCase().replace(/\s/g, '');
    if (s !== 'URP' && !GSTIN.test(s)) v.fail(k(f), 'Enter the 15-character GSTIN, or URP if unregistered.');
    else out[f] = s;
  }
  return out;
}

/**
 * `body.invoices[]`: one header per invoice number. When `known` is given, a header whose number no cargo
 * line carries is a field error. Field errors are keyed `invoices.<index>.<field>`.
 */
export function parseInvoiceHeaders(
  v: Validator,
  body: Record<string, unknown>,
  known: string[] | null,
): InvoiceHeaderInput[] {
  const list = body.invoices;
  if (list == null) return [];
  if (!Array.isArray(list)) {
    v.fail('invoices', 'Send the invoices as a list.');
    return [];
  }
  if (list.length > 50) {
    v.fail('invoices', 'Add at most 50 invoices.');
    return [];
  }
  const keys = known ? new Set(known.map(invoiceKey)) : null;
  const seen = new Set<string>();
  const out: InvoiceHeaderInput[] = [];
  list.forEach((item, i) => {
    const h = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const k = (f: string) => `invoices.${i}.${f}`;
    const number = String(h.number ?? '').trim().replace(/\s+/g, ' ');
    if (!number) return v.fail(k('number'), 'Enter the invoice number.');
    if (keys && !keys.has(invoiceKey(number))) return v.fail(k('number'), 'No material line carries this invoice number.');
    if (seen.has(invoiceKey(number))) return v.fail(k('number'), 'This invoice is listed twice.');
    seen.add(invoiceKey(number));
    out.push({ number, ...readInvoiceHeader(v, h, k) });
  });
  return out;
}
