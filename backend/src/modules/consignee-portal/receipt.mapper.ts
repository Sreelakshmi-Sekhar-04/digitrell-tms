import type { DeliveryConfirmation } from '@prisma/client';

export const RECEIPT_LABEL: Record<string, string> = {
  ACCEPTED: 'Received in full',
  ACCEPTED_WITH_DISCREPANCY: 'Received with shortage or damage',
  REJECTED: 'Rejected',
};

/** The consignee's own receipt of a shipment, as both the shipper and the consignee see it. */
export const receiptView = (r: DeliveryConfirmation | null) =>
  r
    ? {
        outcome: r.outcome,
        label: RECEIPT_LABEL[r.outcome] ?? r.outcome,
        receivedAt: r.receivedAt,
        receivedQty: r.receivedQty,
        shortQty: r.shortQty,
        damagedQty: r.damagedQty,
        remarks: r.remarks,
        rejectReason: r.rejectReason,
        confirmedAt: r.createdAt,
      }
    : null;
