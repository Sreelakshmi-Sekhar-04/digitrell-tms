import type { LrDraft } from '@/types/carrier.types';

/** The LR form keeps every field as text; numbers are converted when it is saved. */
export type LrItemForm = {
  packages: string;
  packageType: string;
  packingType: string;
  description: string;
  actualWeight: string;
  chargedWeight: string;
  weightUnit: string;
  invoiceNo: string;
  invoiceValue: string;
};
export type LrForm = {
  copyLabels: string[];
  bookingBranch: string;
  deliveryBranch: string;
  distanceKm: string;
  freightAmount: string;
  freightType: string;
  paymentStatus: string;
  gstPayer: string;
  gstRatePct: string;
  gstAmount: string;
  freightRemarks: string;
  riskType: string;
  insurer: string;
  policyNo: string;
  insuredValue: string;
  specialHandling: string;
  remarks: string;
  terms: string;
  consignorAckName: string;
  consignorAckAt: string;
  carrierRepName: string;
  ewayBill: string;
  ewayValidUntil: string;
  items: LrItemForm[];
};

const t = (v: string | number | null | undefined) => (v == null ? '' : String(v));

export const draftToForm = (d: LrDraft): LrForm => ({
  copyLabels: d.copyLabels,
  bookingBranch: t(d.bookingBranch),
  deliveryBranch: t(d.deliveryBranch),
  distanceKm: t(d.distanceKm),
  freightAmount: t(d.freightAmount),
  freightType: d.freightType,
  paymentStatus: d.paymentStatus,
  gstPayer: t(d.gstPayer),
  gstRatePct: t(d.gstRatePct),
  gstAmount: t(d.gstAmount),
  freightRemarks: t(d.freightRemarks),
  riskType: t(d.riskType),
  insurer: t(d.insurer),
  policyNo: t(d.policyNo),
  insuredValue: t(d.insuredValue),
  specialHandling: t(d.specialHandling),
  remarks: t(d.remarks),
  terms: t(d.terms),
  consignorAckName: t(d.consignorAckName),
  // datetime-local wants "YYYY-MM-DDTHH:mm" in IST
  consignorAckAt: d.consignorAckAt
    ? new Date(new Date(d.consignorAckAt).getTime() + 5.5 * 3600_000).toISOString().slice(0, 16)
    : '',
  carrierRepName: t(d.carrierRepName),
  ewayBill: t(d.ewayBill),
  ewayValidUntil: t(d.ewayValidUntil),
  items: d.items.map((i) => ({
    packages: t(i.packages),
    packageType: i.packageType,
    packingType: t(i.packingType),
    description: i.description,
    actualWeight: t(i.actualWeight),
    chargedWeight: t(i.chargedWeight),
    weightUnit: i.weightUnit,
    invoiceNo: t(i.invoiceNo),
    invoiceValue: t(i.invoiceValue),
  })),
});

/** What the API gets: blank fields are sent as empty so a cleared field is cleared. */
export const formToPayload = (f: LrForm) => ({
  ...f,
  consignorAckAt: f.consignorAckAt ? new Date(`${f.consignorAckAt}:00+05:30`).toISOString() : '',
  items: f.items,
});

/** Count of items entered, for the section summary. */
export const goodsSummary = (f: LrForm) => {
  const w = f.items.reduce((a, i) => a + (Number(i.actualWeight) || 0), 0);
  return `${f.items.length} line${f.items.length === 1 ? '' : 's'}, ${w.toLocaleString('en-IN')} kg`;
};
