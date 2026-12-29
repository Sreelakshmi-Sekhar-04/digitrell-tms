import type { Address, Company, GoodsInvoice, TripMaterial } from '@prisma/client';
import { gstStateCode } from '../../constants/eway.constants';
import { toNumber } from '../../utils/number.utils';
import type { EwbGenerateInput, EwbItem, EwbParty } from './eway.provider';
import { normaliseVehicle, PINCODE, round2 } from './eway.rules';

/** Builds what is sent to the e-way bill system from the booking data, and lists what is still missing and who must fill it. */

export interface PayloadTrip {
  oversized: boolean;
  truckNumber: string | null;
  pickupAddress: Address | null;
  dropAddress: Address | null;
  lane: { distanceKm: number | null } | null;
}
export type PayloadInvoice = GoodsInvoice & { materials: TripMaterial[] };
export interface Missing {
  field: string;
  label: string;
  owner: 'SHIPPER' | 'CARRIER';
}

const GSTIN = /^\d{2}[A-Z0-9]{13}$/;

/** State code: the first two digits of the GSTIN when it is one, else from the address state name. */
export function stateCodeOf(gstin: string | null | undefined, state: string | null | undefined) {
  const g = (gstin ?? '').trim().toUpperCase();
  return GSTIN.test(g) ? g.slice(0, 2) : gstStateCode(state);
}

export function partyGstin(invoice: { fromGstin: string | null; toGstin: string | null }, a: Address | null, side: 'from' | 'to') {
  return ((side === 'from' ? invoice.fromGstin : invoice.toGstin) ?? a?.gstin ?? '').trim().toUpperCase();
}

export function invoiceStates(trip: Pick<PayloadTrip, 'pickupAddress' | 'dropAddress'>, invoice: { fromGstin: string | null; toGstin: string | null }) {
  return {
    fromStateCode: stateCodeOf(partyGstin(invoice, trip.pickupAddress, 'from'), trip.pickupAddress?.state),
    toStateCode: stateCodeOf(partyGstin(invoice, trip.dropAddress, 'to'), trip.dropAddress?.state),
  };
}

function partyOf(a: Address | null, gstin: string, who: 'from' | 'to', missing: Missing[]): EwbParty {
  const prefix = who === 'from' ? 'Pickup' : 'Drop';
  const owner = 'SHIPPER' as const;
  if (!a) {
    missing.push({ field: `${who}.address`, label: `${prefix} address`, owner });
    return { gstin, name: '', addr1: '', place: '', pincode: '', stateCode: '' };
  }
  const stateCode = stateCodeOf(gstin, a.state) ?? '';
  if (!gstin) missing.push({ field: `${who}.gstin`, label: `${prefix} GSTIN (or URP)`, owner });
  if (!PINCODE.test(a.pincode ?? '')) missing.push({ field: `${who}.pincode`, label: `${prefix} pincode`, owner });
  if (!stateCode) missing.push({ field: `${who}.state`, label: `${prefix} state`, owner });
  return {
    gstin: gstin || 'URP',
    name: a.consigneeName || a.name,
    addr1: a.line1,
    place: a.city,
    pincode: a.pincode ?? '',
    stateCode,
  };
}

const n = (v: unknown) => toNumber(v as never) ?? 0;

/** Line tax: the entered amount, else rate x taxable (Rs 2 places). */
function lineTax(taxable: number, rate: number | null, amount: number | null) {
  return amount ?? round2((taxable * (rate ?? 0)) / 100);
}

export function buildPayload(
  trip: PayloadTrip,
  invoice: PayloadInvoice,
  carrier: Pick<Company, 'name' | 'gstin' | 'transporterId'>,
  o: { distanceKm: number | null; withVehicle: boolean },
) {
  const missing: Missing[] = [];
  if (!invoice.date) missing.push({ field: 'invoice.date', label: 'Invoice date', owner: 'SHIPPER' });
  if (invoice.value == null) missing.push({ field: 'invoice.value', label: 'Invoice value', owner: 'SHIPPER' });
  const from = partyOf(trip.pickupAddress, partyGstin(invoice, trip.pickupAddress, 'from'), 'from', missing);
  const to = partyOf(trip.dropAddress, partyGstin(invoice, trip.dropAddress, 'to'), 'to', missing);

  const lines = [...invoice.materials].sort((a, b) => a.position - b.position);
  if (!lines.length) missing.push({ field: 'materials', label: 'Goods lines on this invoice', owner: 'SHIPPER' });
  const items: EwbItem[] = [];
  const t = { taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0 };
  lines.forEach((m, i) => {
    const key = `materials.${i}`;
    const lab = `Line ${i + 1} (${m.name})`;
    if (!m.hsnCode || !/^\d{4,8}$/.test(m.hsnCode)) missing.push({ field: `${key}.hsnCode`, label: `${lab}: HSN code`, owner: 'SHIPPER' });
    if (!m.uqc) missing.push({ field: `${key}.uqc`, label: `${lab}: unit (UQC)`, owner: 'SHIPPER' });
    if (m.taxableValue == null) missing.push({ field: `${key}.taxableValue`, label: `${lab}: taxable value`, owner: 'SHIPPER' });
    const noRates = [m.cgstRate, m.sgstRate, m.igstRate].every((r) => r == null);
    if (noRates) missing.push({ field: `${key}.gstRate`, label: `${lab}: GST rate`, owner: 'SHIPPER' });
    const taxable = n(m.taxableValue);
    const rate = (r: unknown) => (r == null ? 0 : n(r));
    const cgst = lineTax(taxable, m.cgstRate == null ? null : rate(m.cgstRate), m.cgstAmount == null ? null : n(m.cgstAmount));
    const sgst = lineTax(taxable, m.sgstRate == null ? null : rate(m.sgstRate), m.sgstAmount == null ? null : n(m.sgstAmount));
    const igst = lineTax(taxable, m.igstRate == null ? null : rate(m.igstRate), m.igstAmount == null ? null : n(m.igstAmount));
    const cess = lineTax(taxable, m.cessRate == null ? null : rate(m.cessRate), m.cessAmount == null ? null : n(m.cessAmount));
    t.taxable += taxable;
    t.cgst += cgst;
    t.sgst += sgst;
    t.igst += igst;
    t.cess += cess;
    items.push({
      name: m.name,
      hsn: m.hsnCode ?? '',
      quantity: m.quantity != null ? n(m.quantity) : m.packageQty,
      uqc: m.uqc ?? '',
      taxable,
      cgstRate: rate(m.cgstRate),
      sgstRate: rate(m.sgstRate),
      igstRate: rate(m.igstRate),
      cessRate: rate(m.cessRate),
    });
  });

  const transporterId = (carrier.transporterId ?? carrier.gstin ?? '').trim().toUpperCase();
  if (!transporterId) missing.push({ field: 'transporter.id', label: 'Your transporter ID (Company profile)', owner: 'CARRIER' });
  const distanceKm = o.distanceKm ?? trip.lane?.distanceKm ?? null;
  if (!distanceKm) missing.push({ field: 'distanceKm', label: 'Distance in km', owner: 'CARRIER' });
  const vehicleNo = o.withVehicle ? normaliseVehicle(trip.truckNumber) : null;
  if (o.withVehicle && !vehicleNo) missing.push({ field: 'vehicleNo', label: 'Truck number (assign a truck first)', owner: 'CARRIER' });

  const other = n(invoice.otherValue);
  const totals = {
    taxable: round2(t.taxable),
    cgst: round2(t.cgst),
    sgst: round2(t.sgst),
    igst: round2(t.igst),
    cess: round2(t.cess),
    other: round2(other),
    invoiceValue: round2(n(invoice.value)),
  };
  const computed = round2(totals.taxable + totals.cgst + totals.sgst + totals.igst + totals.cess + totals.other);
  const payload: EwbGenerateInput = {
    docType: invoice.docType ?? 'INV',
    docNo: invoice.number,
    docDate: invoice.date ? invoice.date.toISOString().slice(0, 10) : '',
    supplyType: invoice.supplyType === 'I' ? 'I' : 'O',
    subSupplyType: invoice.subSupplyType ?? 'SUPPLY',
    transactionType: invoice.transactionType ?? 'REGULAR',
    from,
    to,
    items,
    totals,
    distanceKm: distanceKm ?? 0,
    transporterId,
    transporterName: carrier.name,
    vehicleNo: vehicleNo || null,
    vehicleType: trip.oversized ? 'O' : 'R',
    transDocNo: null,
    transDocDate: null,
  };
  const totalMismatch = invoice.value != null && !missing.length && Math.abs(computed - totals.invoiceValue) > 1 ? computed : null;
  return { payload, missing, totalMismatch };
}
