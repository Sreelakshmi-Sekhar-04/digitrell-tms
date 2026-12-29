import type { EwayBill, EwayBillVehicle, ConsolidatedEwayBill, GoodsInvoice } from '@prisma/client';
import { toNumber } from '../../utils/number.utils';
import { cancelWindowOpen, extendWindowOpen, isExpiredNow } from './eway.rules';

export type EwbRow = EwayBill & { invoice?: Pick<GoodsInvoice, 'number'> | null; vehicles?: EwayBillVehicle[] };

/**
 * One e-way bill as a screen needs it. The shipper gets the plain facts; the carrier also gets the provider, the
 * Part-B history and what can still be done. API logs and credentials never leave the service.
 */
export function toEwbView(e: EwbRow, kind: 'SHIPPER' | 'CARRIER', now = new Date()) {
  const expiredNow = e.status === 'ACTIVE' && isExpiredNow(e.validUntil, now);
  const base = {
    id: e.id,
    number: e.number,
    status: e.status,
    source: e.source,
    invoiceId: e.invoiceId,
    invoiceNumber: e.invoice?.number ?? null,
    generatedAt: e.generatedAt,
    validUntil: e.validUntil,
    vehicleNo: e.vehicleNo,
    distanceKm: e.distanceKm,
    expiredNow,
    // Only the flag, never the provider name, reaches the shipper.
    isMock: e.provider === 'mock',
  };
  if (kind === 'SHIPPER') return base;
  const live = e.status === 'ACTIVE';
  return {
    ...base,
    provider: e.provider,
    vehicleType: e.vehicleType,
    extendCount: e.extendCount,
    consolidatedId: e.consolidatedId,
    cancelReasonCode: e.cancelReasonCode,
    cancelRemark: e.cancelRemark,
    cancelledAt: e.cancelledAt,
    vehicles: (e.vehicles ?? [])
      .slice()
      .sort((a, b) => b.changedAt.getTime() - a.changedAt.getTime())
      .map((v) => ({ vehicleNo: v.vehicleNo, reasonCode: v.reasonCode, remark: v.remark, fromPlace: v.fromPlace, validUntil: v.validUntil, changedAt: v.changedAt })),
    canCancel: live && cancelWindowOpen(e.generatedAt, now),
    canExtend: live && e.source !== 'MANUAL' && !!e.vehicleNo && extendWindowOpen(e.validUntil, now),
    cancelNote: e.source === 'MANUAL' ? 'This number was entered by hand. Cancel it on the e-way bill portal yourself; here it is only marked void.' : null,
  };
}

export const toConsolidatedView = (c: ConsolidatedEwayBill & { ewayBills?: Pick<EwayBill, 'id' | 'number'>[] }) => ({
  id: c.id,
  number: c.number,
  vehicleNo: c.vehicleNo,
  status: c.status,
  generatedAt: c.generatedAt,
  ewayBills: (c.ewayBills ?? []).map((e) => ({ id: e.id, number: e.number })),
});

export const toInvoiceView = (i: GoodsInvoice) => ({
  id: i.id,
  number: i.number,
  date: i.date ? i.date.toISOString().slice(0, 10) : null,
  value: toNumber(i.value),
});
