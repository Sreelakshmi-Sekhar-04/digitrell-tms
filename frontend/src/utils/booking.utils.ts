import { MAX_WEIGHT_TONNES, WEIGHT_UNITS, emptyMaterial } from '@/constants/booking.constants';
import type { BookingForm, MaterialLine, MaterialRow, WeightUnit } from '@/types/booking.types';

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
    consigneeLabel: _cl,
    receiverName: _n,
    receiverPhone: _p,
    weight: _w,
    weightUnit: _u,
    budget: _b,
    sourcingMode: _m,
    carrierIds: _ids,
    quoteWindowHours: _h,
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
    receiverContact: receiverLine(form),
    consigneeId: form.consigneeId || undefined,
    consigneeContactId: form.consigneeId && form.consigneeContactId ? form.consigneeContactId : undefined,
    weightTonnes: toTonnes(form.weight, form.weightUnit),
    budget: budgetNumber(form.budget) ?? undefined,
    bodyType: form.bodyType || undefined,
    sourcingMode: form.sourcingMode || undefined,
    carrierIds: form.sourcingMode === 'CONTRACT' ? form.carrierIds : undefined,
    quoteWindowHours:
      form.sourcingMode === 'BROADCAST' && form.quoteWindowHours ? Number(form.quoteWindowHours) : undefined,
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
    };
  });
/** A form row as one line for the confirm step: "Biscuits – 500 Cartons (40×30×30 cm)". */
export const materialRowLine = (r: MaterialRow) => {
  const sized = [r.length, r.width, r.height].every((x) => x.trim());
  return `${r.name.trim()} – ${r.packageQty.trim()} ${r.packageUnit}${sized ? ` (${r.length}×${r.width}×${r.height} ${r.dimUnit})` : ''}`;
};
