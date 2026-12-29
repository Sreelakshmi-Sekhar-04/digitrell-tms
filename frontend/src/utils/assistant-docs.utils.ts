/**
 * The documents of one shipment as the chat lists them (View / Download). One list per side, built from the detail the
 * chat already reads, and pointing only at the endpoints that side already uses (each checks the company or driver).
 */
import { api } from '@/lib/api';
import { dateShort } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import { STORED_POD_PHOTO } from '@/constants/trip.constants';
import type { ChatDoc, GuideBlock, GuideIntent } from '@/types/assistant.types';
import type { LoadDetail } from '@/types/carrier.types';
import type { DriverExpense, DriverTrip } from '@/types/driver.types';
import type { TripDetail } from '@/types/trip.types';

export type DocOnly = Extract<GuideIntent, { kind: 'docs' }>['only'];
/** The kind a doc belongs to (its key up to the colon). */
export const kindOf = (d: ChatDoc) => d.key.split(':')[0]!;

const PHOTO_LABEL: Record<string, string> = { REFUSAL: 'Refusal photo', DELIVERY: 'Delivery photo', CONSIGNEE: 'Consignee photo' };
const photos = (base: string, number: string, list: { id: string; kind: string }[]): ChatDoc[] =>
  list.map((p, i) => ({
    key: `PHOTO:${p.id}`,
    label: `${PHOTO_LABEL[p.kind] ?? 'Photo'}${list.length > 1 ? ` ${i + 1}` : ''}`,
    path: `${base}/delivery-photos/${p.id}`,
    filename: `PHOTO-${number}-${i + 1}`,
  }));
const receipt = (path: string, number: string, i: number, e: { type: string; amount: number }): ChatDoc => ({
  key: `RECEIPT:${path}`,
  label: `Expense receipt: ${e.type.toLowerCase()} ${rupees(e.amount)}`,
  path,
  filename: `RECEIPT-${number}-${i + 1}`,
});

/** Shipper: the LR, e-way bill, POD photo, delivery photos and the carrier's invoice of one trip. */
export function shipperDocs(t: TripDetail): ChatDoc[] {
  const out: ChatDoc[] = [];
  const lr = t.documents.find((d) => d.kind === 'LR');
  if (lr) out.push({ key: 'LR', label: `LR ${lr.number ?? ''}`.trim(), sub: `Issued ${dateShort(lr.at)}`, path: `/trips/${t.id}/lr`, html: true, filename: `LR-${lr.number ?? t.number}` });
  const eway = t.documents.find((d) => d.kind === 'EWAY_BILL');
  if (eway) out.push({ key: 'EWAY', label: `E-way bill ${eway.number ?? ''}`.trim(), sub: eway.validUntil ? `Valid until ${dateShort(eway.validUntil)}` : undefined, filename: `EWAY-${eway.number ?? t.number}` });
  const pod = t.documents.find((d) => d.kind === 'POD');
  if (pod) {
    const file = pod.fileUrl === STORED_POD_PHOTO;
    out.push({ key: 'POD', label: 'POD photo', sub: file ? (t.pod.accepted ? 'Accepted' : 'Received') : 'Received, no photo', ...(file ? { path: `/trips/${t.id}/pod/photo` } : {}), filename: `POD-${t.number}` });
  }
  out.push(...photos(`/trips/${t.id}`, t.number, t.deliveryPhotos));
  if (t.invoice) out.push({ key: 'INVOICE', label: `Invoice ${t.invoice.number}`, sub: `${rupees(t.invoice.total)} · ${t.invoice.status.toLowerCase()}`, path: `/trips/${t.id}/invoice/print`, html: true, filename: `INVOICE-${t.invoice.number}` });
  return out;
}

/** Carrier: the same for one load (the invoice only for the roles that bill, as in the load's own summary), a voided LR shown as void with the one that replaced it, and driver expense receipts. */
export function carrierDocs(l: LoadDetail, receipts: { id: string; type: string; amount: number }[] = [], canBill = true): ChatDoc[] {
  const x = l.execution;
  if (!x) return [];
  const out: ChatDoc[] = [];
  const live = x.documents.find((d) => d.kind === 'LR' && !d.isVoid);
  for (const d of x.documents.filter((d) => d.kind === 'LR')) {
    if (d.isVoid) out.push({ key: `LR:void:${d.number}`, label: `LR ${d.number ?? ''}`.trim(), void: true, sub: `Void${d.voidReason ? `: ${d.voidReason}` : ''}${live ? ` · replaced by ${live.number}` : ''}`, filename: `LR-${d.number}-void` });
    else out.push({ key: 'LR', label: `LR ${d.number ?? ''}`.trim(), sub: x.lr ? `Issued ${dateShort(x.lr.issuedAt)}` : undefined, path: `/carrier/loads/${l.id}/lr`, html: true, filename: `LR-${d.number ?? l.number}` });
  }
  const eway = x.documents.find((d) => d.kind === 'EWAY_BILL' && !d.isVoid);
  if (eway) out.push({ key: 'EWAY', label: `E-way bill ${eway.number ?? ''}`.trim(), sub: eway.validUntil ? `Valid until ${dateShort(eway.validUntil)}` : undefined, filename: `EWAY-${eway.number ?? l.number}` });
  const pod = x.documents.find((d) => d.kind === 'POD');
  if (pod) {
    const file = pod.fileUrl === STORED_POD_PHOTO;
    out.push({ key: 'POD', label: 'POD photo', sub: file ? (x.pod?.accepted ? 'Accepted' : 'Uploaded') : 'Uploaded, no photo', ...(file ? { path: `/carrier/loads/${l.id}/pod/photo` } : {}), filename: `POD-${l.number}` });
  }
  out.push(...photos(`/carrier/loads/${l.id}`, l.number, x.photos));
  if (x.invoice && canBill) out.push({ key: 'INVOICE', label: `Invoice ${x.invoice.number}`, sub: `${rupees(x.invoice.total)} · ${x.invoice.status.toLowerCase()}`, path: `/carrier/loads/${l.id}/invoice/print`, html: true, filename: `INVOICE-${x.invoice.number}` });
  receipts.forEach((e, i) => out.push(receipt(`/carrier/driver-expenses/${e.id}/receipt`, l.number, i, e)));
  return out;
}

/** Driver: the LR (no freight), e-way bill number, the POD photo they uploaded and their own expense receipts for this trip. */
export function driverDocs(t: DriverTrip, expenses: DriverExpense[] = []): ChatDoc[] {
  const out: ChatDoc[] = [];
  if (t.lrNumber) out.push({ key: 'LR', label: `LR ${t.lrNumber}`, path: `/driver/trips/${t.id}/lr`, html: true, filename: `LR-${t.lrNumber}` });
  if (t.ewayBillNumber) out.push({ key: 'EWAY', label: `E-way bill ${t.ewayBillNumber}`, filename: `EWAY-${t.ewayBillNumber}` });
  if (t.podUploaded) out.push({ key: 'POD', label: 'POD photo', path: `/driver/trips/${t.id}/pod/photo`, filename: `POD-${t.number}` });
  expenses.filter((e) => e.tripId === t.id && e.hasReceipt).forEach((e, i) => out.push(receipt(`/driver/expenses/${e.id}/receipt`, t.number, i, e)));
  return out;
}

/** What the carrier's expense receipts for one shipment are (the carrier's own drivers only; the API scopes the list). */
export async function carrierReceipts(number: string) {
  try {
    const r = await api<{ expenses: { id: string; tripNumber: string; type: string; amount: number; receiptUrl: string | null }[] }>('/carrier/driver-expenses');
    return r.expenses.filter((e) => e.tripNumber === number && e.receiptUrl);
  } catch {
    return [];
  }
}

const NONE_YET: Record<string, string> = {
  LR: 'The LR is issued after a truck and driver are assigned.',
  POD: 'The POD comes after delivery.',
  INVOICE: 'No invoice has been sent yet.',
  EWAY: 'No e-way bill number has been added yet.',
  PHOTO: 'No delivery photos were taken.',
};
const ONLY_LABEL: Record<string, string> = { LR: 'LR', POD: 'POD', INVOICE: 'invoice', EWAY: 'e-way bill', PHOTO: 'delivery photos' };

/** The chat's answer for a shipment's documents (all, or the one kind asked for). */
export function docsMessage(id: string, number: string, all: ChatDoc[], only: DocOnly, nav: GuideBlock['nav'], more: GuideBlock['options'] = []): { tripId: string; trip: { number: string }; content: string; guide: GuideBlock } {
  const docs = only ? all.filter((d) => kindOf(d) === only) : all;
  if (!docs.length) {
    const what = only ? ONLY_LABEL[only] : 'documents';
    return {
      tripId: id,
      trip: { number },
      content: `**${number}** has no ${what} yet. ${only ? NONE_YET[only] : 'The LR comes first, after a truck and driver are assigned.'}`,
      guide: { options: [...(only && all.length ? [{ label: 'All documents', intent: { kind: 'docs', id } as GuideIntent }] : []), ...more], nav },
    };
  }
  const head = only ? `The ${ONLY_LABEL[only]} for **${number}**` : `Documents for **${number}** (${docs.length})`;
  return { tripId: id, trip: { number }, content: head, guide: { docs, options: [...(only && all.length > docs.length ? [{ label: 'All documents', intent: { kind: 'docs', id } as GuideIntent }] : []), ...more], nav } };
}
