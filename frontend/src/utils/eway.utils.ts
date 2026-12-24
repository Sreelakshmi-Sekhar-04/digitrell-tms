import type { MaterialRow } from '@/types/booking.types';
import type { LineTax } from '@/types/trip.types';

/*
 * E-way bill fields on the booking form. Everything stays a string while typed; the API checks it.
 * Amounts are filled from taxable value and rate (the person can still change them).
 */

const num = (s?: string) => {
  const n = Number(String(s ?? '').replace(/[,₹%\s]/g, ''));
  return String(s ?? '').trim() && Number.isFinite(n) ? n : null;
};
const round2 = (n: number) => Math.round(n * 100) / 100;
const text = (n: number | null | undefined) => (n == null ? '' : String(n));

type Part = 'cgst' | 'sgst' | 'igst' | 'cess';
const PARTS: Part[] = ['cgst', 'sgst', 'igst', 'cess'];

/** Fills each tax amount from the taxable value and its rate; clears it when either is missing. */
export function withAmounts(r: MaterialRow): MaterialRow {
  const taxable = num(r.taxableValue);
  const out = { ...r };
  for (const p of PARTS) {
    const rate = num(r[`${p}Rate`]);
    out[`${p}Amount`] = taxable != null && rate != null ? String(round2((taxable * rate) / 100)) : '';
  }
  return out;
}

/**
 * Picks a GST slab: same-state goods split it into CGST and SGST halves, other-state goods take IGST.
 * `intrastate` null (an address is not chosen yet) is treated as same-state; the rates stay editable.
 */
export function applySlab(r: MaterialRow, slab: string, intrastate: boolean | null): MaterialRow {
  const rate = num(slab);
  const next: MaterialRow = { ...r, gstSlab: slab };
  if (rate == null) return withAmounts({ ...next, cgstRate: '', sgstRate: '', igstRate: '' });
  return withAmounts(
    intrastate === false
      ? { ...next, cgstRate: '', sgstRate: '', igstRate: String(rate) }
      : { ...next, cgstRate: String(rate / 2), sgstRate: String(rate / 2), igstRate: '' },
  );
}

/** The slab a line's rates add up to ('' when it has none or a custom one). */
export const slabOf = (r: MaterialRow) => {
  const total = (num(r.igstRate) ?? 0) || (num(r.cgstRate) ?? 0) + (num(r.sgstRate) ?? 0);
  return total ? String(total) : '';
};

/** The e-way bill fields of a line as an API body (empty ones left out). */
export function taxBody(r: MaterialRow) {
  const pick = (v?: string) => v?.trim() || undefined;
  return {
    hsnCode: pick(r.hsnCode),
    uqc: pick(r.uqc),
    quantity: pick(r.quantity),
    taxableValue: pick(r.taxableValue),
    cgstRate: pick(r.cgstRate),
    sgstRate: pick(r.sgstRate),
    igstRate: pick(r.igstRate),
    cessRate: pick(r.cessRate),
    cgstAmount: pick(r.cgstAmount),
    sgstAmount: pick(r.sgstAmount),
    igstAmount: pick(r.igstAmount),
    cessAmount: pick(r.cessAmount),
  };
}

/** Tax fields from the API back into form strings. */
export const rowTaxFields = (t: LineTax | null | undefined): Partial<MaterialRow> =>
  t
    ? {
        hsnCode: t.hsnCode ?? '',
        uqc: t.uqc ?? '',
        quantity: text(t.quantity),
        taxableValue: text(t.taxableValue),
        cgstRate: text(t.cgstRate),
        sgstRate: text(t.sgstRate),
        igstRate: text(t.igstRate),
        cessRate: text(t.cessRate),
        cgstAmount: text(t.cgstAmount),
        sgstAmount: text(t.sgstAmount),
        igstAmount: text(t.igstAmount),
        cessAmount: text(t.cessAmount),
      }
    : {};

const HEADER_FIELDS = ['docType', 'supplyType', 'subSupplyType', 'transactionType'] as const;

/**
 * `body.invoices[]`: one header per distinct invoice number, from the first line that has the field set.
 * Left out entirely when no header field is typed, so an edit never clears what is already stored.
 */
export function invoicesBody(rows: MaterialRow[]) {
  const byNo = new Map<string, Record<string, string>>();
  for (const r of rows) {
    const no = r.invoiceNo?.trim();
    if (!no) continue;
    const key = no.toLowerCase();
    const h = byNo.get(key) ?? { number: no };
    for (const f of HEADER_FIELDS) if (!h[f] && r[f]?.trim()) h[f] = r[f]!.trim();
    byNo.set(key, h);
  }
  const list = [...byNo.values()].filter((h) => Object.keys(h).length > 1);
  return list.length ? list : undefined;
}

/** True when a line has any e-way bill field typed (so its section opens by itself). */
export const hasEwayData = (r: MaterialRow) =>
  [r.hsnCode, r.uqc, r.quantity, r.taxableValue, r.cgstRate, r.sgstRate, r.igstRate, r.cessRate, ...HEADER_FIELDS.map((f) => r[f])].some(
    (x) => x?.trim(),
  );

/** Same state on both ends: true or false; null when either address is unknown. */
export const isIntrastate = (a?: { state?: string | null } | null, b?: { state?: string | null } | null) =>
  a?.state && b?.state ? a.state.trim().toLowerCase() === b.state.trim().toLowerCase() : null;

