import type {
  Address,
  AuditLog,
  Consignee,
  DeliveryConfirmation,
  Document,
  Trip,
  TripException,
  TripMaterial,
} from '@prisma/client';
import { toNumber } from '../../utils/number.utils';
import { CONSIGNEE_SEES_DRIVER } from '../../constants/portal.constants';
import { receiptView } from './receipt.mapper';

/**
 * What a consignee may see. Built field by field: never the freight, budget, quotes, invoices, claims,
 * contract rates, carrier scores or the shipper's internal notes and reference.
 */

export type ShipmentRow = Trip & {
  pickupAddress: Address | null;
  dropAddress: Address | null;
  carrier: { name: string } | null;
  shipper: { name: string };
  confirmation: DeliveryConfirmation | null;
  exceptions: TripException[];
};

/** Status in the receiver's words. */
export const CONSIGNEE_STATUS_LABEL: Record<string, string> = {
  REQUEST_RECEIVED: 'Being planned',
  BOOKED: 'Being planned',
  QUOTES_REQUESTED: 'Being planned',
  QUOTES_RECEIVED: 'Being planned',
  AWARDED: 'Carrier confirmed',
  SOURCING_TRUCK: 'Carrier confirmed',
  TRUCK_CONFIRMED: 'Truck assigned',
  CLEARED: 'Truck assigned',
  READY_FOR_PICKUP: 'Ready for pickup',
  IN_TRANSIT: 'In transit',
  ON_HOLD: 'Delayed on the road',
  DELIVERED: 'Delivered',
  POD_RECEIVED: 'Delivered',
  INVOICED: 'Delivered',
  CLOSED: 'Delivered',
  CANCELLED: 'Cancelled',
};

const DELIVERED = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'];

function receiptState(t: ShipmentRow, atDrop: boolean) {
  if (t.confirmation) return 'RECORDED';
  if (DELIVERED.includes(t.status) || (t.status === 'IN_TRANSIT' && atDrop)) return 'PENDING';
  return 'NOT_YET';
}

export function consigneeShipmentRow(t: ShipmentRow, atDrop: boolean) {
  return {
    id: t.id,
    number: t.number,
    status: t.status,
    statusLabel: CONSIGNEE_STATUS_LABEL[t.status] ?? t.status,
    shipper: t.shipper.name,
    from: t.pickupAddress?.city ?? null,
    to: t.dropAddress ? { name: t.dropAddress.name, city: t.dropAddress.city } : null,
    pickupDate: t.pickupDate,
    expectedAt: t.eta ?? t.promisedEta ?? null,
    deliveredAt: t.deliveredAt,
    carrier: t.carrier?.name ?? null,
    material: t.material,
    receipt: receiptState(t, atDrop),
    receiptLabel: t.confirmation ? receiptView(t.confirmation)!.label : null,
    attention: t.status === 'ON_HOLD' || t.exceptions.some((x) => !['RESOLVED', 'NOTICE'].includes(x.status)),
  };
}

const TIMELINE_LABEL: Record<string, string> = {
  TRACK_LOADED: 'Dispatched from pickup',
  TRACK_LOCATION: 'Location update',
  TRACK_REACHED_DROP: 'Truck reached your location',
  DELIVERED: 'Marked delivered by the driver',
  POD_RECEIVED: 'Proof of delivery uploaded',
  DELAY_NOTICE: 'Delay reported',
  EXCEPTION_REPORTED: 'Held up on the road',
  EXCEPTION_RESOLVED: 'Back on the road',
  CONSIGNEE_READY: 'You confirmed you are ready to receive',
  RECEIPT_CONFIRMED: 'You confirmed receipt',
  RECEIPT_REJECTED: 'You rejected the delivery',
};

export function consigneeShipmentView(
  t: ShipmentRow & { materials: TripMaterial[]; documents: Document[] },
  timeline: AuditLog[],
  files: { id: string; fileName: string; mimeType: string; createdAt: Date }[],
  atDrop: boolean,
  consignee: Consignee | null,
) {
  const showDriver = (CONSIGNEE_SEES_DRIVER as readonly string[]).includes(t.status);
  const lr = t.documents.find((d) => d.kind === 'LR' && !d.isVoid);
  const pod = t.documents.find((d) => d.kind === 'POD' && !d.isVoid);
  const open = t.exceptions.find((x) => !['RESOLVED', 'NOTICE'].includes(x.status));
  return {
    ...consigneeShipmentRow(t, atDrop),
    origin: t.pickupAddress ? { name: t.pickupAddress.name, city: t.pickupAddress.city } : null,
    destination: t.dropAddress
      ? { name: t.dropAddress.name, line1: t.dropAddress.line1, city: t.dropAddress.city, hours: t.dropAddress.hours }
      : null,
    reportingAt: t.reportingAt,
    lastLocation: ['IN_TRANSIT', 'ON_HOLD'].includes(t.status) ? t.lastLocation : null,
    lastUpdateAt: t.lastUpdateAt,
    driver: showDriver && t.driverName ? { name: t.driverName, phone: t.driverPhone } : null,
    vehicle: showDriver && t.truckNumber ? { number: t.truckNumber, truckType: t.truckType } : null,
    cargo: {
      summary: t.material,
      weightKg: toNumber(t.weightKg),
      lines: t.materials.map((m) => ({ name: m.name, qty: m.packageQty, unit: m.packageUnit })),
      totalPackages: t.materials.reduce((s, m) => s + m.packageQty, 0),
    },
    deliveryOrderNo: t.deliveryOrderNo,
    deliveryInstructions: consignee?.deliveryNotes ?? null,
    driverDelivery: t.deliveredAt ? { at: t.deliveredAt, goodQty: t.goodQty, damagedQty: t.damagedQty } : null,
    delay: open ? { kind: open.kind, since: open.createdAt } : null,
    documents: {
      lrNumber: lr?.number ?? null,
      podAvailable: !!pod && pod.fileUrl === 'stored:pod-photo',
      files: files.map((f) => ({ id: f.id, fileName: f.fileName, mimeType: f.mimeType, at: f.createdAt })),
    },
    receiptDetail: receiptView(t.confirmation),
    canConfirmReceipt: receiptState(t, atDrop) === 'PENDING',
    canMarkReady: !DELIVERED.includes(t.status) && t.status !== 'CANCELLED',
    timeline: timeline.map((r) => {
      const d = (r.data ?? {}) as Record<string, unknown>;
      return {
        action: r.action,
        label: TIMELINE_LABEL[r.action] ?? r.action,
        at: r.createdAt,
        location: r.action === 'TRACK_LOCATION' ? ((d.location as string | null) ?? null) : null,
      };
    }),
  };
}
