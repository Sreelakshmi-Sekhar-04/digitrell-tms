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

export interface DriverAccess {
  userId: string | null;
  name: string | null;
  email: string | null;
  status: 'NONE' | 'INVITED' | 'ACTIVE' | 'REVOKED';
  invitePath: string | null;
}

export interface Driver {
  id: string;
  /** System driver ID, e.g. DR-1001. */
  code: string;
  name: string;
  phone: string;
  countryCode: string;
  altPhone: string | null;
  address: string | null;
  associationType: string | null;
  licenceIssuingState: string | null;
  licenceIssueDate: string | null;
  usualTruck: { id: string; number: string } | null;
  licenceFile: { fileName: string; uploadedAt: string } | null;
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
  email: string | null;
  access: DriverAccess;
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
  | 'quoted'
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

export interface LoadMaterial {
  name: string;
  packageQty: number;
  packageUnit: string;
  dimensions: { length: number; width: number; height: number; unit: string } | null;
}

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
  /** One line per cargo item; empty on older shipments (use `material`). */
  materials: LoadMaterial[];
  oversized: boolean;
  weightTonnes: number | null;
  truckType: string | null;
  /** Body type the shipper asked for, if any. */
  bodyType?: string | null;
  amount: number | null;
  respondBy: string | null;
  panel: LoadPanel;
  label: string;
  tone: Tone;
  group: LoadGroup;
  nextStep: string;
  stage: number;
}

/** Carrier approvals inbox row: an invoice above the limit (owner) or a driver advance above the limit (owner or accounts, never the maker). */
export interface CarrierApproval {
  id: string;
  kind?: 'INVOICE' | 'DRIVER_ADVANCE';
  /** Advance rows only. */
  driverName?: string;
  purpose?: string;
  mode?: string;
  madeBy?: string;
  ownRequest?: boolean;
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
  papers: { label: string; expiry: string | null; state: DocState }[];
}

export interface AssignDriver {
  id: string;
  code: string;
  name: string;
  phone: string;
  countryCode: string;
  carrierName: string | null;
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
  remarks?: string | null;
  photo?: { id: string; fileName: string } | null;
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

export interface DriverHistoryRow {
  driverName: string;
  truckNumber: string | null;
  assignedAt: string;
  assignedBy: string | null;
  acknowledgedAt: string | null;
  endedAt: string | null;
  endReason: string | null;
  current: boolean;
}

export interface LoadReceipt {
  outcome: string;
  label: string;
  receivedAt: string | null;
  shortQty: number | null;
  damagedQty: number | null;
  remarks: string | null;
  rejectReason: string | null;
}

export interface LoadDetail extends LoadSummary {
  driverHistory?: DriverHistoryRow[];
  consignee?: { name: string; contactName: string | null; phone: string | null; deliveryNotes: string | null } | null;
  receipt?: LoadReceipt | null;
  pickup: { name: string; city: string; line1: string } | null;
  drop: { name: string; city: string; line1: string | null } | null;
  /** Present while the offer awaits an answer, or after a quote that can still be revised. */
  offer: LoadOffer | null;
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
    /** POD documents with status, reject reason and pages (Pending verification, Approved, Rejected). */
    podDocs: {
      current: PodDocView | null;
      history: PodDocView[];
      canUpload: boolean;
    } | null;
    lrState: LrDraftResponse['state'];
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
      source?: 'CARRIER' | 'DRIVER';
      reason?: string | null;
      /** The category in words; older codes use their legacy labels. */
      reasonLabel?: string | null;
      location?: string | null;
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

/** One row of the Home "Active shipments" table: the load summary plus tracking and document fields. */
export interface CarrierActiveRow extends LoadSummary {
  status: string;
  health: 'on-track' | 'at-risk' | 'delayed' | null;
  eta: string | null;
  promisedEta: string | null;
  lastLocation: string | null;
  lastUpdateAt: string | null;
  awardedAt: string | null;
  deliveredAt: string | null;
  podAcceptedAt: string | null;
  truckNumber: string | null;
  driverName: string | null;
  documents: { kind: string; number: string | null; fileUrl: string | null }[];
  invoice: { number: string; at: string; total: number | null } | null;
}

/** Counts of this carrier's own active trips by the fixed health rule. */
export interface CarrierActiveStats {
  active: number;
  onTrack: number;
  atRisk: number;
  delayed: number;
  avgDelayHours: number | null;
}

/** Carrier Home (`/carrier/home`) response. */
export interface CarrierHomeRes {
  activeStats: CarrierActiveStats;
  activeTrips: CarrierActiveRow[];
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
  maxAdvancePct: number;
  advanceApprovalAbove: number;
  backupApproverId: string | null;
  autonomy: Record<PolicyAgent, number>;
  approvers: { id: string; name: string; roles: string[] }[];
}
export type PolicyForm = {
  bandPct: string;
  marginFloorPct: string;
  invoiceApprovalAbove: string;
  maxAdvancePct: string;
  advanceApprovalAbove: string;
  backupApproverId: string;
  autonomy: Record<PolicyAgent, number>;
};

export type LrSeries = {
  prefix: string;
  nextNumber: number;
  preview: string;
  inUse: boolean;
  terms: string | null;
  bookingBranch: string | null;
  defaultRisk: string | null;
} | null;

export type CarrierUserForm = { name: string; phone: string; email: string; roles: string[]; language: string };
export type DriverForm = {
  name: string;
  countryCode: string;
  phone: string;
  altPhone: string;
  address: string;
  associationType: string;
  licenceIssuingState: string;
  licenceIssueDate: string;
  usualTruckId: string;
  email: string;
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

/** Offer block on the load page (sourcing modes). WATERFALL = older one-by-one offers. */
export interface LoadOffer {
  amount: number | null;
  respondBy: string | null;
  freeTrucks: string[];
  mode: 'CONTRACT' | 'BROADCAST' | 'WATERFALL';
  action: 'ACCEPT_OR_PASS' | 'QUOTE';
  contractRate: number | null;
  myQuote: {
    amount: number | null;
    includes: string | null;
    truckTypeOffered: string | null;
    canPickupAt: string | null;
    validUntil: string | null;
    transitDays: number | null;
    note: string | null;
    quotedAt: string | null;
  } | null;
}

// ---------- Driver advances (carrier only) ----------

export type AdvancePurpose = 'DIESEL' | 'TOLL' | 'FOOD' | 'LOADING' | 'OTHER';
export type AdvanceMode = 'UPI' | 'CASH';
export type AdvanceStatus = 'PENDING_APPROVAL' | 'PAID' | 'CANCELLED' | 'REJECTED';

export interface AdvanceRow {
  id: string;
  kind: 'ADVANCE' | 'REVERSAL';
  amount: number;
  purpose: AdvancePurpose;
  mode: string;
  upiIdUsed: string | null;
  reference: string | null;
  note: string | null;
  status: AdvanceStatus;
  createdBy: string | null;
  approvedBy: string | null;
  paidAt: string | null;
  createdAt: string;
  reversesId: string | null;
  cancelReason: string | null;
  rejectReason: string | null;
  canCancel: boolean;
  canReverse: boolean;
}

/** GET /carrier/loads/:id/money */
export interface TripMoney {
  freight: number;
  detention: number;
  claimDeduction: number;
  invoiceAmount: number;
  advanceCap: number;
  advancePct: number | null;
  advancesPaid: number;
  advancesPending: number;
  available: number;
  expenses: number | null;
  driverBalance: number | null;
  margin: number | null;
  approvalAbove: number | null;
  /** Pending plus paid advances so far; adding the new amount tells the form whether approval is needed. */
  approvalBase: number;
  ownerBypass: boolean;
  advances: AdvanceRow[];
  driver: { id: string; name: string; upiId: string | null; upiVerified: boolean } | null;
  canGive: boolean;
  reasonCannotGive: string | null;
}

// ---------- Structured LR (working copy, prefill, history) ----------

export interface LrItemRow {
  packages: number;
  packageType: string;
  packingType: string | null;
  description: string;
  actualWeight: number | null;
  chargedWeight: number | null;
  weightUnit: string;
  invoiceNo: string | null;
  invoiceValue: number | null;
  remarks: string | null;
}

export interface LrDraft {
  copyLabels: string[];
  bookingBranch: string | null;
  deliveryBranch: string | null;
  distanceKm: number | null;
  freightAmount: number | null;
  freightType: string;
  paymentStatus: string;
  gstPayer: string | null;
  gstRatePct: number | null;
  gstAmount: number | null;
  freightRemarks: string | null;
  riskType: string | null;
  insurer: string | null;
  policyNo: string | null;
  insuredValue: number | null;
  specialHandling: string | null;
  remarks: string | null;
  terms: string | null;
  consignorAckName: string | null;
  consignorAckAt: string | null;
  carrierRepName: string | null;
  ewayBill: string | null;
  ewayValidUntil: string | null;
  items: LrItemRow[];
}

export interface LrPrefill {
  consignor: {
    name: string;
    gstin: string | null;
    pan: string | null;
    address: string;
    pickupAddress: string;
    contact: string | null;
  };
  consignee: {
    name: string;
    legalName: string;
    gstin: string;
    pan: string | null;
    registeredAddress: string;
    deliveryAddress: string;
    contact: string | null;
  };
  route: { from: string; to: string; lane: string };
  vehicle: { number: string; truckType: string; bodyType: string };
  driver: { name: string; phone: string; licenceNumber: string };
  carrier: { name: string; address: string; gstin: string | null; pan: string | null };
  eway: { number: string | null; validUntil: string | null };
  freight: { agreed: number | null; lr: number | null };
  refs: { shipmentNo: string; bookingRef: string | null; deliveryOrderNo: string | null };
}

export interface LrDraftResponse {
  draft: LrDraft;
  prefill: LrPrefill;
  missing: string[];
  state: 'DRAFT' | 'GENERATED' | 'ISSUED' | 'POD_SUBMITTED' | 'POD_VERIFIED' | null;
  lrNumber: string | null;
  editable: boolean;
}

export interface LrHistoryResponse {
  state: LrDraftResponse['state'];
  current: { number: string | null; issuedAt: string; ewayBill: string | null; ewayValidUntil: string | null } | null;
  history: {
    id: string;
    number: string | null;
    issuedAt: string;
    issuedBy: string | null;
    isVoid: boolean;
    voidReason: string | null;
    voidedAt: string | null;
  }[];
}

export interface PodDocView {
  id: string;
  status: 'SUBMITTED' | 'PENDING_VERIFICATION' | 'APPROVED' | 'REJECTED';
  uploadedAt: string;
  remarks: string | null;
  rejectReason: string | null;
  verifiedAt: string | null;
  pages: { id: string; fileName: string; mimeType: string }[];
}

export interface LoadExpense {
  id: string;
  type: string;
  amount: number | null;
  currency: string;
  expenseDate: string | null;
  remarks: string | null;
  source: 'DRIVER' | 'CARRIER';
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  hasReceipt: boolean;
  rejectReason: string | null;
  createdBy: string | null;
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
}
export interface LoadExpenses {
  expenses: LoadExpense[];
  approvedTotal: number;
  submittedTotal: number;
}
