import type { DeliveryConfirmation } from '@prisma/client';

export const RECEIPT_LABEL: Record<string, string> = {
  ACCEPTED: 'Received in full',
  PARTIAL: 'Received partly (short)',
  ACCEPTED_WITH_DISCREPANCY: 'Received with damage or wrong goods',
  REJECTED: 'Rejected',
};

/** The consignee's own receipt of a shipment, as the consignee, the shipper and the carrier see it. */
export const receiptView = (r: DeliveryConfirmation | null) =>
  r
    ? {
        outcome: r.outcome,
        label: RECEIPT_LABEL[r.outcome] ?? r.outcome,
        receivedAt: r.receivedAt,
        expectedQty: r.expectedQty,
        unit: r.unit,
        receivedQty: r.receivedQty,
        shortQty: r.shortQty,
        damagedQty: r.damagedQty,
        wrongQty: r.wrongQty,
        // Expected minus received, when both are known (negative = more than shipped).
        differenceQty: r.expectedQty != null && r.receivedQty != null ? r.expectedQty - r.receivedQty : null,
        receiverName: r.receiverName,
        receiverContact: r.receiverContact,
        onBehalf: r.onBehalf,
        discrepancyStatus: r.discrepancyStatus,
        remarks: r.remarks,
        rejectReason: r.rejectReason,
        confirmedAt: r.createdAt,
      }
    : null;

/** The shipper's own view adds how a discrepancy was settled. Never sent to the carrier or the consignee. */
export const shipperReceiptView = (r: DeliveryConfirmation | null, resolvedBy?: string | null) => {
  const v = receiptView(r);
  return v && r
    ? { ...v, resolvedAt: r.resolvedAt, resolvedBy: resolvedBy ?? null, resolutionNote: r.resolutionNote }
    : null;
};
