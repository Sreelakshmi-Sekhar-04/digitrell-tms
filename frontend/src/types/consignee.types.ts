export type ReceiptState = 'NOT_YET' | 'PENDING' | 'RECORDED';
export type ReceiptOutcome = 'ACCEPTED' | 'PARTIAL' | 'ACCEPTED_WITH_DISCREPANCY' | 'REJECTED';

export interface ConsigneeShipmentRow {
  id: string;
  number: string;
  status: string;
  statusLabel: string;
  shipper: string;
  from: string | null;
  to: { name: string; city: string } | null;
  pickupDate: string | null;
  expectedAt: string | null;
  deliveredAt: string | null;
  carrier: string | null;
  material: string | null;
  receipt: ReceiptState;
  receiptLabel: string | null;
  attention: boolean;
}

export interface ConsigneeHome {
  consigneeName: string | null;
  counts: { expected: number; today: number; inTransit: number; delivered: number; pendingConfirmation: number; attention: number };
  today: ConsigneeShipmentRow[];
  pendingConfirmation: ConsigneeShipmentRow[];
  attention: ConsigneeShipmentRow[];
  inTransit: ConsigneeShipmentRow[];
}

export interface ReceiptDetail {
  outcome: ReceiptOutcome;
  label: string;
  receivedAt: string;
  expectedQty: number | null;
  unit: string | null;
  receivedQty: number | null;
  shortQty: number | null;
  damagedQty: number | null;
  wrongQty: number | null;
  differenceQty: number | null;
  receiverName: string | null;
  receiverContact: string | null;
  onBehalf: boolean;
  discrepancyStatus: 'OPEN' | 'RESOLVED' | null;
  remarks: string | null;
  rejectReason: string | null;
  confirmedAt: string;
}

export interface ConsigneeShipment extends ConsigneeShipmentRow {
  origin: { name: string; city: string } | null;
  destination: { name: string; line1: string | null; city: string; hours: string | null } | null;
  reportingAt: string | null;
  lastLocation: string | null;
  lastUpdateAt: string | null;
  driver: { name: string; phone: string | null } | null;
  vehicle: { number: string; truckType: string | null } | null;
  cargo: {
    summary: string | null;
    weightKg: number | null;
    lines: { name: string; qty: number; unit: string | null }[];
    totalPackages: number;
  };
  deliveryOrderNo: string | null;
  deliveryInstructions: string | null;
  driverDelivery: { at: string; goodQty: number | null; damagedQty: number | null } | null;
  delay: { kind: string; since: string } | null;
  documents: {
    lrNumber: string | null;
    podAvailable: boolean;
    files: { id: string; fileName: string; mimeType: string; at: string }[];
  };
  receiptDetail: ReceiptDetail | null;
  canConfirmReceipt: boolean;
  canMarkReady: boolean;
  timeline: { action: string; label: string; at: string; location: string | null }[];
}

export interface ConsigneeProfile {
  number: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  deliveryNotes: string | null;
  shipper: string;
  you: { name: string };
}
