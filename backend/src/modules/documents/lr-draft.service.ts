import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, badRequest } from '../../errors/http-error';
import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import type { Actor } from '../../types/auth.types';
import { loadTrip, type TripFull } from '../tender/tender.service';
import { buildPrefill, ensureDraft, missingOf, resolveLr, type LrDetailRow } from './lr-content.service';
import { deriveLrState } from './lr-state.service';
import { LR_EDITABLE } from './lr.service';
import type { parseLrDraft } from './lr.validation';

/** The carrier's own trip, or a 404. */
export async function ownTrip(tripId: string, carrierId: string): Promise<TripFull> {
  const trip = await loadTrip(tripId);
  if (trip.carrierId !== carrierId) throw new HttpError(404, 'NOT_FOUND', 'Shipment not found.');
  return trip;
}

/** The working copy as the form shows it (numbers as numbers, dates as ISO). */
export function draftView(d: LrDetailRow, ewayBill: string | null) {
  return {
    copyLabels: d.copyLabels,
    bookingBranch: d.bookingBranch,
    deliveryBranch: d.deliveryBranch,
    distanceKm: d.distanceKm,
    freightAmount: toNumber(d.freightAmount),
    freightType: d.freightType,
    paymentStatus: d.paymentStatus,
    gstPayer: d.gstPayer,
    gstRatePct: toNumber(d.gstRatePct),
    gstAmount: toNumber(d.gstAmount),
    freightRemarks: d.freightRemarks,
    riskType: d.riskType,
    insurer: d.insurer,
    policyNo: d.policyNo,
    insuredValue: toNumber(d.insuredValue),
    specialHandling: d.specialHandling,
    remarks: d.remarks,
    terms: d.terms,
    consignorAckName: d.consignorAckName,
    consignorAckAt: d.consignorAckAt,
    carrierRepName: d.carrierRepName,
    ewayBill,
    ewayValidUntil: isoDate(d.ewayValidUntil),
    updatedAt: d.updatedAt,
    items: [...d.items]
      .sort((a, b) => a.position - b.position)
      .map((i) => ({
        packages: i.packages,
        packageType: i.packageType,
        packingType: i.packingType,
        description: i.description,
        actualWeight: toNumber(i.actualWeight),
        chargedWeight: toNumber(i.chargedWeight),
        weightUnit: i.weightUnit,
        invoiceNo: i.invoiceNo,
        invoiceValue: toNumber(i.invoiceValue),
        remarks: i.remarks,
      })),
  };
}

/** Draft + live prefill + what is missing + derived state, for the LR form. */
export async function draftResponse(trip: TripFull, d: LrDetailRow) {
  const pre = await buildPrefill(trip, d);
  const content = resolveLr(trip, d, pre);
  const lr = trip.documents.find((x) => x.kind === 'LR' && !x.isVoid);
  return {
    draft: draftView(d, pre.eway.number),
    prefill: pre,
    missing: missingOf(content),
    state: deriveLrState(trip, trip.documents, true),
    lrNumber: lr?.number ?? null,
    editable: (LR_EDITABLE as readonly string[]).includes(trip.status),
  };
}

export async function getDraft(tripId: string, carrierId: string) {
  const trip = await ownTrip(tripId, carrierId);
  return draftResponse(trip, await ensureDraft(trip, carrierId));
}

export async function saveDraft(
  tripId: string,
  carrierId: string,
  by: Actor,
  input: ReturnType<typeof parseLrDraft>,
) {
  const trip = await ownTrip(tripId, carrierId);
  if (!(LR_EDITABLE as readonly string[]).includes(trip.status))
    throw new HttpError(409, 'WRONG_STATE', 'The LR can be edited only before the trip is on the road.');
  const cur = await ensureDraft(trip, carrierId);
  // A freight figure other than the agreed one needs a remark (the three figures never overwrite each other).
  const agreed = toNumber(trip.awardedAmount);
  const freight = 'freightAmount' in input.data ? toNumber(input.data.freightAmount as never) : toNumber(cur.freightAmount);
  const remark = 'freightRemarks' in input.data ? input.data.freightRemarks : cur.freightRemarks;
  if (freight != null && agreed != null && freight !== agreed && !remark)
    throw badRequest('Say why the LR freight differs from the agreed amount.', {
      freightRemarks: 'Say why the LR freight differs from the agreed amount.',
    });
  await prisma.$transaction(async (tx) => {
    await tx.lrDetail.update({ where: { id: cur.id }, data: { ...input.data, updatedById: by.id } });
    if (input.items) {
      await tx.lrItem.deleteMany({ where: { lrDetailId: cur.id } });
      await tx.lrItem.createMany({ data: input.items.map((i) => ({ ...i, lrDetailId: cur.id })) });
    }
    if (input.eway) {
      const old = trip.documents.find((d) => d.kind === 'EWAY_BILL' && !d.isVoid);
      const validUntil = (input.data.ewayValidUntil as Date | null | undefined) ?? old?.validUntil ?? null;
      if (input.eway.value && old?.number !== input.eway.value) {
        if (old)
          await tx.document.update({ where: { id: old.id }, data: { isVoid: true, voidedById: by.id, voidedAt: new Date() } });
        await tx.document.create({
          data: { tripId: trip.id, kind: 'EWAY_BILL', number: input.eway.value, validUntil, issuedById: by.id },
        });
      } else if (input.eway.value && old && 'ewayValidUntil' in input.data) {
        await tx.document.update({ where: { id: old.id }, data: { validUntil } });
      }
    } else if ('ewayValidUntil' in input.data) {
      const old = trip.documents.find((d) => d.kind === 'EWAY_BILL' && !d.isVoid);
      if (old) await tx.document.update({ where: { id: old.id }, data: { validUntil: input.data.ewayValidUntil as Date | null } });
    }
  });
  await audit(by.id, 'LR_DRAFT_SAVED', { by: by.name }, { tripId: trip.id });
  return getDraft(tripId, carrierId);
}
