import type { ConsigneeReceipt, DriverReport } from '@/types/consignee.types';

type Place = { name: string; city: string; line1: string; contactName: string | null; contactPhone: string | null; hours: string | null } | null;

/** A trip card in the driver app. No rates or commercial fields exist in these types (or in the API). */
export interface DriverTripCard {
  id: string;
  number: string;
  status: string;
  statusLabel: string;
  pickup: Place;
  drop: Place;
  pickupDate: string | null;
  reportingAt: string | null;
  pickupEta: string | null;
  eta: string | null;
  deliveredAt: string | null;
  truckNumber: string | null;
  truckType: string | null;
  nextAction: { key: string; label: string } | null;
  acknowledged: boolean;
}

export interface DriverTripDetail extends DriverTripCard {
  shipper: string;
  bodyType: string | null;
  lrNumber: string | null;
  podUploaded: boolean;
  cargo: { summary: string | null; weightKg: number | null; oversized: boolean; lines: { name: string; packageQty: number; packageUnit: string }[] };
  consignee: { name: string; contactName: string | null; mobile: string | null; altPhone: string | null; address: string | null; deliveryNotes: string | null } | null;
  receiverContact: string | null;
  instructions: string[];
  lastLocation: string | null;
  delivery: { at: string; goodQty: number | null; damagedQty: number | null; remarks: string | null } | null;
  steps: Record<'acknowledgedAt' | 'reachedPickupAt' | 'loadingStartedAt' | 'loadingDoneAt' | 'departedAt' | 'reachedDropAt' | 'deliveredAt', string | null>;
  reports: DriverReport[];
}

/** A shipment card in the consignee app. */
export interface ConsigneeShipmentCard {
  id: string;
  number: string;
  status: string;
  statusLabel: string;
  bucket: 'EXCEPTION' | 'PENDING_CONFIRMATION' | 'IN_TRANSIT' | 'TODAY' | 'EXPECTED' | 'DONE' | 'CANCELLED';
  shipper: string;
  from: string | null;
  to: string | null;
  pickupDate: string | null;
  eta: string | null;
  deliveredAt: string | null;
  material: string | null;
  truckNumber: string | null;
  confirmed: boolean;
  decision: 'ACCEPTED' | 'REJECTED' | null;
}

export interface ConsigneeShipmentDetail extends ConsigneeShipmentCard {
  carrier: string | null;
  lrNumber: string | null;
  cargo: { weightKg: number | null; totalPackages: number | null; lines: { name: string; packageQty: number; packageUnit: string }[] };
  truck: { number: string; driverName: string | null; driverPhone: string | null } | null;
  lastLocation: string | null;
  onHold: boolean;
  driverDelivery: { at: string; goodQty: number | null; damagedQty: number | null } | null;
  canMarkReady: boolean;
  canConfirm: boolean;
  receipt: ConsigneeReceipt | null;
  timeline: { label: string; at: string; location: string | null }[];
}
