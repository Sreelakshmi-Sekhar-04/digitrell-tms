import { fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import { MAX_WEIGHT_TONNES, WEIGHT_UNITS, emptyMaterial } from '@/constants/booking.constants';
import type { BookingForm, MaterialLine, MaterialRow, WeightUnit } from '@/types/booking.types';
import { invoicesBody, rowTaxFields, slabOf, taxBody } from '@/utils/eway.utils';

/** Receiver name and mobile are stored together as one contact line, e.g. "Ravi, +91 98765 43210". */
export const phoneDigits = (s: string) => s.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');

export const receiverLine = (f: BookingForm) => {
  const d = phoneDigits(f.receiverPhone);
  const phone = d ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : '';
  return [f.receiverName.trim(), phone].filter(Boolean).join(', ');
};

/** "2027-03-31" → "Wed, 31 Mar". */
export const prettyDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

export const receiverPhoneError = (f: BookingForm) => {
  const d = phoneDigits(f.receiverPhone);
  return d && !/^[6-9]\d{9}$/.test(d) ? 'Enter a 10-digit Indian mobile number.' : '';
};

/** The request body: the receiver is sent as one contact line, and fields old drafts may carry are dropped. */
export const bookingBody = (form: BookingForm) => {
  const {
    receiverName: _n,
    receiverPhone: _p,
    weight: _w,
    weightUnit: _u,
    budget: _b,
    sourcingMode: _m,
    carrierIds: _ids,
    quoteWindowHours: _h,
    autoTime: _at,
    autoCarrierId: _ac,
    declinedCarrierId: _dc,
    ...rest
  } = form;
  // Old drafts may still carry a reference, a combined contact or a tonnes-only weight; none is asked for any more.
  const {
    reference: _r,
    receiverContact: _c,
    weightTonnes: _t,
    ...clean
  } = rest as typeof rest & { reference?: string; receiverContact?: string; weightTonnes?: string };
  return {
    ...clean,
    material: undefined, // old drafts: replaced by materials
    materials: materialsBody(form.materials, form.oversized),
    invoices: invoicesBody(form.materials),
    receiverContact: receiverLine(form),
    weightTonnes: toTonnes(form.weight, form.weightUnit),
    budget: budgetNumber(form.budget) ?? undefined,
    // Chosen under the suggested trucks; also decides which capacity commitments apply to a contract booking.
    bodyType: form.bodyType || undefined,
    expectedDeliveryAt: form.expectedDeliveryAt || undefined,
    sourcingMode: form.sourcingMode || undefined,
    carrierIds: form.sourcingMode === 'CONTRACT' ? form.carrierIds : undefined,
    quoteWindowHours: form.sourcingMode && form.quoteWindowHours ? Number(form.quoteWindowHours) : undefined,
    deliveryType: form.deliveryType || undefined,
    freightTerms: form.freightTerms || undefined,
    riskType: form.riskType || undefined,
    insuranceNote: form.insuranceNote?.trim() || undefined,
  };
};

/** The typed budget ("1,20,000") as rupees; null when empty or not a number. */
export const budgetNumber = (s: string) => {
  const n = Number(s.replace(/,/g, '').trim());
  return s.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

/** The typed weight as a number (a comma works as the decimal mark); NaN when it isn't one. */
const parseWeight = (s: string) => Number(s.trim().replace(',', '.'));

/** Typed weight in any unit → tonnes (to the kg), as the API expects; '' when nothing usable was typed. */
export const toTonnes = (weight: string, unit: WeightUnit): number | '' => {
  const n = parseWeight(weight);
  if (!weight.trim() || !Number.isFinite(n)) return '';
  const perUnit = WEIGHT_UNITS.find((u) => u.value === unit)?.tonnes ?? 1;
  return Math.round(n * perUnit * 1000) / 1000;
};

/** Checks the weight before it is sent, so a kg or pound value gets a message in its own unit. */
export const weightError = (f: BookingForm) => {
  if (!f.weight.trim()) return 'Enter the weight.';
  const t = toTonnes(f.weight, f.weightUnit);
  if (t === '') return 'Enter the weight as a number, e.g. 14.';
  if (t <= 0 || t > MAX_WEIGHT_TONNES) {
    const unit = WEIGHT_UNITS.find((u) => u.value === f.weightUnit)!;
    const max = Math.floor(MAX_WEIGHT_TONNES / unit.tonnes).toLocaleString('en-IN');
    return `Weight must be more than 0 and at most ${max} ${unit.label}.`;
  }
  return '';
};

/** "4,500 kg (4.5 t)", or "14 t" when typed in tonnes: for the confirm step. */
export const weightLabel = (f: BookingForm) => {
  const t = toTonnes(f.weight, f.weightUnit);
  if (f.weightUnit === 't' || t === '') return `${f.weight} t`;
  const unit = WEIGHT_UNITS.find((u) => u.value === f.weightUnit)!;
  return `${f.weight} ${unit.label} (${t.toLocaleString('en-IN', { maximumFractionDigits: 3 })} t)`;
};

/** "Name – 500 Cartons (40×30×30 cm)": one cargo line as shown to people. */
export const materialLine = (m: MaterialLine) =>
  `${m.name} – ${m.packageQty.toLocaleString('en-IN')} ${m.packageUnit}${
    m.dimensions ? ` (${m.dimensions.length}×${m.dimensions.width}×${m.dimensions.height} ${m.dimensions.unit})` : ''
  }`;

/** "Inv SP/26/0871 · 04 Dec 2026 · ₹18,40,000 · 14,800 kg": a cargo line's LR details, '' when none. */
export const materialLrLine = (m: MaterialLine) =>
  [
    m.invoice ? `Invoice ${m.invoice.number}` : '',
    m.invoice?.date
      ? new Date(`${m.invoice.date}T00:00:00Z`).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : '',
    m.invoice?.value != null ? `₹${m.invoice.value.toLocaleString('en-IN')}` : '',
    m.weightKg != null ? `${m.weightKg.toLocaleString('en-IN')} kg` : '',
  ]
    .filter(Boolean)
    .join(' · ');

/** A shipment's cargo lines, falling back to the material text on shipments booked before quantities were kept. */
export const materialLines = (t: { material?: string | null; materials?: MaterialLine[] }) =>
  t.materials?.length ? t.materials.map(materialLine) : t.material ? [t.material] : [];

/** API lines back into form rows (Edit shipment). */
export const rowsFromLines = (lines: MaterialLine[] | undefined, fallbackName?: string | null): MaterialRow[] =>
  lines?.length
    ? lines.map((m) => ({
        name: m.name,
        packageQty: String(m.packageQty),
        packageUnit: m.packageUnit,
        length: m.dimensions ? String(m.dimensions.length) : '',
        width: m.dimensions ? String(m.dimensions.width) : '',
        height: m.dimensions ? String(m.dimensions.height) : '',
        dimUnit: m.dimensions?.unit ?? 'cm',
        weightKg: m.weightKg != null ? String(m.weightKg) : '',
        invoiceNo: m.invoice?.number ?? '',
        invoiceDate: m.invoice?.date ?? '',
        invoiceValue: m.invoice?.value != null ? toRupeeInput(String(m.invoice.value)) : '',
        ...rowTaxFields(m.tax),
        gstSlab: slabOf({ ...emptyMaterial(), ...rowTaxFields(m.tax) }),
      }))
    : [{ ...emptyMaterial(), name: fallbackName ?? '' }];

/** Form rows as the API body: dimensions go only when typed (or required by oversized cargo). */
export const materialsBody = (rows: MaterialRow[], oversized: boolean) =>
  rows.map((r) => {
    const sized = oversized || [r.length, r.width, r.height].some((x) => x.trim());
    return {
      name: r.name,
      packageQty: r.packageQty.trim(),
      packageUnit: r.packageUnit,
      ...(sized
        ? { dimensions: { length: r.length.trim(), width: r.width.trim(), height: r.height.trim(), unit: r.dimUnit } }
        : {}),
      weightKg: r.weightKg?.trim() || undefined,
      invoice: r.invoiceNo?.trim()
        ? { number: r.invoiceNo.trim(), date: r.invoiceDate || undefined, value: fromRupeeInput(r.invoiceValue ?? '') }
        : undefined,
      ...taxBody(r),
    };
  });
/** A form row as one line for the confirm step: "Biscuits – 500 Cartons (40×30×30 cm)". */
export const materialRowLine = (r: MaterialRow) => {
  const sized = [r.length, r.width, r.height].every((x) => x.trim());
  return `${r.name.trim()} – ${r.packageQty.trim()} ${r.packageUnit}${sized ? ` (${r.length}×${r.width}×${r.height} ${r.dimUnit})` : ''}`;
};

/** The declared total in kg (any unit), or null when nothing usable is typed. */
export const declaredKg = (weight: string, unit: WeightUnit): number | null => {
  const t = toTonnes(weight, unit);
  return t === '' || t <= 0 ? null : Math.round(t * 1000);
};

const lineKgOf = (s?: string) => {
  const n = Number((s ?? '').replace(/,/g, '').trim());
  return (s ?? '').trim() && Number.isFinite(n) && n > 0 ? n : null;
};

const kgText = (n: number) => `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`;

export type WeightCheck =
  | { kind: 'none' }
  | { kind: 'incomplete'; missing: number[]; message: string }
  | { kind: 'over'; message: string }
  | { kind: 'under'; message: string }
  | { kind: 'match' };

/**
 * Compares the actual weights on the material lines with the declared total (both in kg).
 * A line without a weight gives "incomplete", never a mismatch; nothing is ever changed.
 */
export function compareWeights(materials: MaterialRow[], declared: number | null): WeightCheck {
  const kgs = materials.map((m) => lineKgOf(m.weightKg));
  if (kgs.every((k) => k == null)) return { kind: 'none' };
  const missing = kgs.flatMap((k, i) => (k == null ? [i + 1] : []));
  if (missing.length) {
    const which = missing.length === 1 ? `line ${missing[0]}` : `lines ${missing.join(', ')}`;
    return {
      kind: 'incomplete',
      missing,
      message: `Actual weight missing on ${which}. Add it to compare with the declared total.`,
    };
  }
  if (declared == null) return { kind: 'none' };
  const sum = Math.round(kgs.reduce<number>((s, k) => s + (k ?? 0), 0) * 100) / 100;
  const diff = Math.round(Math.abs(declared - sum) * 100) / 100;
  if (diff === 0) return { kind: 'match' };
  const both = `Actual weights add up to ${kgText(sum)}; declared total is ${kgText(declared)}`;
  return sum > declared
    ? { kind: 'over', message: `${both}. The lines weigh ${kgText(diff)} more than the declared total. Raise the total or correct the lines.` }
    : { kind: 'under', message: `${both} (${kgText(diff)} less). Check this is right; nothing has been changed.` };
}

/** Invoice numbers that appear on several lines with a different date or value: returns those numbers. */
export function conflictingInvoices(materials: MaterialRow[]): string[] {
  const seen = new Map<string, Set<string>>();
  const bad = new Set<string>();
  for (const m of materials) {
    const no = (m.invoiceNo ?? '').trim().toLowerCase();
    if (!no) continue;
    const sig = `${m.invoiceDate ?? ''}|${(m.invoiceValue ?? '').replace(/,/g, '')}`;
    const set = seen.get(no) ?? new Set<string>();
    set.add(sig);
    seen.set(no, set);
    if (set.size > 1) bad.add(no);
  }
  return materials
    .map((m) => (m.invoiceNo ?? '').trim())
    .filter((n, i, a) => bad.has(n.toLowerCase()) && a.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i);
}
