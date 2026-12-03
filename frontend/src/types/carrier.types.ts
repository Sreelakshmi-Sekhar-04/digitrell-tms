import type { Tone } from '@/components/ui/Chip';
import { lrNumber } from '@/utils/format.utils';

export type DocState = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'MISSING';

export interface TruckDoc {
  key: string;
  label: string;
  expiry: string | null;
  state: DocState;
  file: { fileName: string; uploadedAt: string } | null;
}

export interface Truck {
  id: string;
  number: string;
  truckType: string;
  ownership: string;
  make: string | null;
  capacityKg: number | null;
  ownerName: string | null;
  ownerPhone: string | null;
  usualDriver: { id: string; name: string } | null;
  currentTrip: string | null;
  isActive: boolean;
  docs: TruckDoc[];
  status: 'INACTIVE' | 'BLOCKED' | 'ON_TRIP' | 'EXPIRING' | 'READY';
  note: string;
  nextExpiry: { label: string; date: string } | null;
}

export interface Driver {
  id: string;
  name: string;
  phone: string;
  language: string;
  licenceNumber: string | null;
  licenceClass: string | null;
  licenceExpiry: string | null;
  licenceState: DocState;
  upi: {
    id: string | null;
    verified: boolean;
    verifiedAt: string | null;
    pending: { upiId: string; byName: string; byMe: boolean } | null;
  };
  currentTrip: string | null;
  isActive: boolean;
  status: 'INACTIVE' | 'BLOCKED' | 'ON_TRIP' | 'FREE';
  note: string;
}

export interface RateCard {
  id: string;
  shipper: { id: string; name: string } | null;
  origin: string;
  destination: string;
  truckType: string;
  rate: number;
  bandPct: number;
  tripCost: number | null;
  bandLow: number;
  bandHigh: number;
  marginPct: number | null;
  validFrom: string;
  validTo: string;
  isActive: boolean;
  status: 'INACTIVE' | 'EXPIRED' | 'UPCOMING' | 'ACTIVE';
}

export interface CarrierUser {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  roles: string[];
  language: string;
  isActive: boolean;
  status: 'ACTIVE' | 'INVITED' | 'INACTIVE';
}

export interface CarrierProfile {
  name: string;
  phone: string | null;
  address: string | null;
  gstin: string | null;
  pan: string | null;
  gstOption: string | null;
  tdsDeclared: boolean;
  tdsDeclaredAt: string | null;
  bankAccountName: string | null;
  bankAccountNo: string | null;
  bankIfsc: string | null;
  missing: string[];
}

// ---------- Loads (phase 3) ----------

export type LoadGroup = 'action' | 'transit' | 'delivered' | 'closed' | 'waiting';

export type LoadPanel =
  | 'offer'
  | 'accepted'
  | 'closedRequest'
  | 'won'
  | 'assigned'
  | 'ready'
  | 'transit'
  | 'hold'
  | 'delivered'
  | 'unbilled'
  | 'invoiced'
  | 'closed'
  | 'cancelled';

export interface LoadSummary {
  id: string;
  number: string;
  shipper: string;
  origin: string | null;
  destination: string | null;
  pickupDate: string | null;
  /** When the truck must be at the plant (read-only for the carrier). */
  reportingAt?: string | null;
  material: string | null;
  weightTonnes: number | null;
  truckType: string | null;
  amount: number | null;
  respondBy: string | null;
  panel: LoadPanel;
  label: string;
  tone: Tone;
  group: LoadGroup;
  nextStep: string;
  stage: number;
}

/** Carrier approvals inbox row: today only invoices above the limit (kind INVOICE); the owner approves or rejects. */
export interface CarrierApproval {
  id: string;
  kind?: 'INVOICE';
  amount?: number;
  kindLabel: string;
  tripId: string | null;
  ref: string;
  summary: string;
  reason: string;
  createdAt: string;
}

export interface AssignTruck {
  id: string;
  number: string;
  truckType: string;
  matchesType: boolean;
  status: Truck['status'];
  note: string;
  usualDriverId: string | null;
  capacityKg: number | null;
}

export interface AssignDriver {
  id: string;
  name: string;
  phone: string;
  licenceClass: string | null;
  licenceExpiry: string | null;
  status: 'FREE' | 'ON_TRIP' | 'BLOCKED';
  note: string;
}

export interface TrackEvent {
  type: string;
  label: string;
  at: string;
  location: string | null;
  eta: string | null;
  detail: string | null;
}

export interface InvoiceDraft {
  freight: number;
  detention: number;
  claimDeduction: number;
  total: number;
  dueDate: string;
  gst: { option: string | null; text: string };
  blocked: { code: string; message: string } | null;
  limit: number | null;
  overLimit: boolean;
  approval: {
    id: string;
    status: 'PENDING' | 'REJECTED';
    requestedByName: string;
    reason: string | null;
    at: string;
  } | null;
  queryReason: string | null;
}

export interface LoadDetail extends LoadSummary {
  pickup: { name: string; city: string; line1: string } | null;
  drop: { name: string; city: string; line1: string | null } | null;
  /** Contract-rate offer: fixed amount, nothing to type. Present only while the offer awaits an answer. */
  offer: { amount: number | null; respondBy: string | null; freeTrucks: string[] } | null;
  execution: {
    awardedAmount: number | null;
    awardedAt: string | null;
    truckNumber: string | null;
    driverName: string | null;
    driverPhone: string | null;
    truckId: string | null;
    driverId: string | null;
    pickupEta: string | null;
    /** Choices for the assign form (won and truck-assigned states only). */
    assignment: { trucks: AssignTruck[]; drivers: AssignDriver[] } | null;
    lr: { number: string | null; issuedAt: string; ewayBill: string | null } | null;
    eta: string | null;
    lastLocation: string | null;
    lastUpdateAt: string | null;
    deliveredAt: string | null;
    goodQty: number | null;
    damagedQty: number | null;
    deliveryRemarks: string | null;
    tracking: { events: TrackEvent[]; reachedPickup: boolean; reachedDrop: boolean };
    /** Trucks and drivers for a swap (on-hold loads only). */
    swapOptions: { trucks: AssignTruck[]; drivers: AssignDriver[] } | null;
    pod: { rule: string; uploaded: boolean; accepted: boolean; hardCopy: boolean; lrNumber: string | null } | null;
    billing: InvoiceDraft | null;
    receiverContact: string | null;
    documents: {
      kind: string;
      number: string | null;
      isVoid: boolean;
      validUntil: string | null;
      voidReason: string | null;
      fileUrl: string | null;
    }[];
    invoice: {
      number: string;
      freight: number;
      detention: number;
      claimDeduction: number;
      total: number;
      status: string;
      dueDate: string;
      paidAt: string | null;
      paymentMode: string | null;
      paymentRef: string | null;
      queryReason: string | null;
      overdue: boolean;
      lastReminderAt: string | null;
    } | null;
    exception: {
      id: string;
      kind: string;
      description: string;
      status: string;
      decisionReason: string | null;
      proposal: {
        fix?: string;
        label?: string;
        newEta?: string | null;
        extraCost?: number;
        payer?: string;
        swap?: { truckNumber: string; driverName: string };
      } | null;
      createdAt: string;
    } | null;
    claims: {
      id: string;
      number: string;
      kind: string;
      qty: number;
      amount: number;
      status: string;
      description: string;
      carrierNote: string | null;
    }[];
  } | null;
  activity: { at: string; text: string }[];
}

/** Carrier Home (`/carrier/home`) response. */
export interface CarrierHomeRes {
  stats: {
    openRequests: { count: number; firstClosesAt: string | null };
    freeTomorrow: { count: number; of: number };
    unbilled: { amount: number; trips: number };
    unpaid: { amount: number; trips: number };
    margin: { pct: number | null; floorPct: number; trips: number };
    onRoad: number;
  };
  approvals: CarrierApproval[];
  approvalsCount: number;
  active: LoadSummary[];
}

export type FleetTabId = 'trucks' | 'drivers' | 'rates' | 'users' | 'profile';
export type LoadsTabId = 'all' | 'action' | 'transit' | 'delivered' | 'closed';

export type PolicyAgent = 'quote' | 'truckAssignment' | 'documents' | 'billing';
export interface CarrierPolicy {
  bandPct: number;
  marginFloorPct: number;
  invoiceApprovalAbove: number;
  backupApproverId: string | null;
  autonomy: Record<PolicyAgent, number>;
  approvers: { id: string; name: string; roles: string[] }[];
}
export type PolicyForm = {
  bandPct: string;
  marginFloorPct: string;
  invoiceApprovalAbove: string;
  backupApproverId: string;
  autonomy: Record<PolicyAgent, number>;
};

export type LrSeries = { prefix: string; nextNumber: number; preview: string; inUse: boolean } | null;

export type CarrierUserForm = { name: string; phone: string; email: string; roles: string[]; language: string };
export type DriverForm = {
  name: string;
  phone: string;
  licenceNumber: string;
  licenceClass: string;
  licenceExpiry: string;
  language: string;
  upiId: string;
};
export type ProfileForm = {
  address: string;
  gstin: string;
  pan: string;
  gstOption: string;
  tdsDeclared: boolean;
  bankAccountName: string;
  bankAccountNo: string;
  bankIfsc: string;
};
export type RateCardForm = {
  shipperId: string;
  origin: string;
  destination: string;
  truckType: string;
  rate: string;
  bandPct: string;
  tripCost: string;
  validFrom: string;
  validTo: string;
};
export type TruckForm = {
  number: string;
  truckType: string;
  ownership: string;
  make: string;
  capacityKg: string;
  ownerName: string;
  ownerPhone: string;
  usualDriverId: string;
  rcExpiry: string;
  insuranceExpiry: string;
  permitExpiry: string;
  fitnessExpiry: string;
  pucExpiry: string;
};

/** A file chosen for a truck paper, and which paper it is (a doc key or ALL_PAPERS). */
export interface DocPick {
  id: string;
  file: File;
  paper: string;
}
