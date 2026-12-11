import { prisma } from '../../lib/prisma';
import { HttpError } from '../../errors/http-error';
import { LR_COPY_LABELS } from '../../constants/lr.constants';
import { loadTrip } from '../tender/tender.service';
import { buildPrefill, ensureDraft, resolveLr, type LrContent } from './lr-content.service';

/**
 * What a printed LR needs: the frozen content (Document.snapshot) for an issued LR, or the live working copy for a
 * preview, plus the receiver block taken from the consignee receipt or the delivery when it exists.
 */
export interface LrPrint {
  content: LrContent;
  number: string | null;
  issuedAt: Date | null;
  issuedBy: string | null;
  watermark: 'DRAFT' | 'VOID' | null;
  voidReason: string | null;
  receiver: {
    name: string | null;
    receivedAt: Date | null;
    qty: number | null;
    damaged: number | null;
    short: number | null;
    remarks: string | null;
  } | null;
}

export type CopyLabel = (typeof LR_COPY_LABELS)[number];

/** `?copy=` value: one label, or null for every label the LR prints. */
export function readCopy(raw: unknown): CopyLabel | null {
  if (raw == null || raw === '' || raw === 'ALL') return null;
  const c = String(raw).toUpperCase();
  if (!(LR_COPY_LABELS as readonly string[]).includes(c))
    throw new HttpError(400, 'VALIDATION_FAILED', 'Choose a valid copy: ' + LR_COPY_LABELS.join(', ') + '.');
  return c as CopyLabel;
}

async function receiverOf(tripId: string): Promise<LrPrint['receiver']> {
  const [conf, trip] = await Promise.all([
    prisma.deliveryConfirmation.findUnique({ where: { tripId } }),
    prisma.trip.findUnique({ where: { id: tripId }, select: { goodQty: true, damagedQty: true, deliveredAt: true } }),
  ]);
  if (conf)
    return {
      name: conf.receiverName,
      receivedAt: conf.receivedAt,
      qty: conf.receivedQty,
      damaged: conf.damagedQty,
      short: conf.shortQty,
      remarks: conf.remarks ?? conf.rejectReason,
    };
  if (trip?.deliveredAt)
    return { name: null, receivedAt: trip.deliveredAt, qty: trip.goodQty, damaged: trip.damagedQty, short: null, remarks: null };
  return null;
}

/** The LR as issued (the current one, or the latest voided one with a VOID mark). */
export async function printIssued(tripId: string): Promise<LrPrint> {
  const trip = await loadTrip(tripId);
  const lr = trip.documents.find((d) => d.kind === 'LR' && !d.isVoid) ?? [...trip.documents].reverse().find((d) => d.kind === 'LR');
  if (!lr) throw new HttpError(404, 'NOT_FOUND', 'No LR has been issued for this shipment yet.');
  const snap = lr.snapshot as (LrContent & { number?: string; issuedAt?: string; issuedBy?: string }) | null;
  let content: LrContent;
  if (snap) content = snap;
  else {
    // An LR issued before snapshots existed: print what the masters say now.
    const draft = await ensureDraft(trip, trip.carrierId!);
    content = resolveLr(trip, draft, await buildPrefill(trip, draft));
  }
  return {
    content,
    number: lr.number,
    issuedAt: snap?.issuedAt ? new Date(snap.issuedAt) : lr.createdAt,
    issuedBy: snap?.issuedBy ?? null,
    watermark: lr.isVoid ? 'VOID' : null,
    voidReason: lr.voidReason,
    receiver: await receiverOf(tripId),
  };
}

/** The draft as it would print, watermarked DRAFT; nothing is issued. */
export async function printPreview(tripId: string, carrierId: string): Promise<LrPrint> {
  const trip = await loadTrip(tripId);
  if (trip.carrierId !== carrierId) throw new HttpError(404, 'NOT_FOUND', 'Shipment not found.');
  const draft = await ensureDraft(trip, carrierId);
  const content = resolveLr(trip, draft, await buildPrefill(trip, draft));
  return { content, number: null, issuedAt: null, issuedBy: null, watermark: 'DRAFT', voidReason: null, receiver: null };
}

/** The copies to print, in the LR's own order. */
export const copiesOf = (p: LrPrint, copy: CopyLabel | null): string[] => {
  const labels = (p.content.copyLabels?.length ? p.content.copyLabels : ['CONSIGNOR', 'CONSIGNEE', 'CARRIER']) as string[];
  return copy ? [copy] : labels;
};

/** Drivers and consignees never see the freight: their copies leave it out. */
export const showsFreight = (label: string) => label !== 'DRIVER' && label !== 'CONSIGNEE';
