import type { LocationParty } from '@/types/master.types';
import type { Consignment } from '@/types/trip.types';
import type { Tone } from '@/components/ui/Chip';
import { lrNumber } from '@/utils/format.utils';
import type { ReasonView } from '@/types/trip.types';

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
  /** Pay per delivered trip, in rupees (null = not set). */
  tripAllowance?: number | null;
  upi: {
    id: string | null;
    verified: boolean;
    verifiedAt: string | null;
    pending: { upiId: string; byName: string; byMe: boolean } | null;
  };
  currentTrip: string | null;
  /** Leave covering today, e.g. "20–24 Dec". */
  onLeave?: string | null;
  isActive: boolean;
  status: 'INACTIVE' | 'BLOCKED' | 'ON_TRIP' | 'FREE';
  /** Driver app login: NONE, INVITED (link not used yet), ACTIVE (password set) or OFF (login switched off). */
  login: 'NONE' | 'INVITED' | 'ACTIVE' | 'OFF';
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
  transporterId: string | null;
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
  /** Only on the carrier's own (won) loads. */
  weightKg?: number | null;
  invoice?: { number: string; date: string | null; value: number | null } | null;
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
  /** The delivery time the shipper gave at booking (read only). */
  expectedDeliveryAt: string | null;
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
}

export interface AssignDriver {
  id: string;
  name: string;
  phone: string;
  licenceClass: string | null;
  licenceExpiry: string | null;
  status: 'FREE' | 'ON_TRIP' | 'BLOCKED' | 'LEAVE';
  note: string;
}

/** Choices for the assign form plus the truck and driver to preselect (null when none is free and compliant). */
export interface AssignOptions {
  trucks: AssignTruck[];
  drivers: AssignDriver[];
  suggested: { truckId: string; driverId: string; reason: string } | null;
  noSuggestionReason: string | null;
  /** The same, structured: null when there is a suggestion. */
  noSuggestion: NoSuggestion | null;
}

/** Why no truck and driver can be suggested; `trips` are undelivered trips to finish first. */
export interface NoSuggestion {
  message: string;
  advice: string | null;
  names: string[];
  trips: { id: string; number: string }[];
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

/** Status of the code sent to the receiver at Reached drop (shared by both sides; the code is never included). */
export interface DeliveryCodeStatus {
  sentAt: string | null;
  expiresAt: string | null;
  to: string | null;
  recipient: 'CONSIGNEE' | 'CONSIGNOR';
  locked: boolean;
  triesLeft: number;
  confirmedAt: string | null;
  confirmedBy: 'OTP' | 'SHIPPER' | 'CONSIGNEE_LINK' | 'INTEGRATION' | null;
}

/** A photo taken at the drop: REFUSAL (driver, refused delivery), DELIVERY (driver) or CONSIGNEE (delivery link). */
export interface DeliveryPhoto {
  id: string;
  kind: 'REFUSAL' | 'DELIVERY' | 'CONSIGNEE';
  fileName: string;
  mimeType: string;
  at: string;
}

export interface LoadDetail extends LoadSummary {
  /** party (consignor / consignee) only once the load is this carrier's: for the LR, e-way bill and delivery. */
  pickup: { name: string; city: string; line1: string; party: LocationParty | null } | null;
  drop: { name: string; city: string; line1: string | null; party: LocationParty | null } | null;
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
    assignment: AssignOptions | null;
    lr: ({ number: string | null; issuedAt: string; ewayBills: LrEwayBill[] } & LrEntry) | null;
    consignment: Consignment | null;
    /** The consignee's delivery code: status only, never the code. */
    deliveryCode: DeliveryCodeStatus | null;
    eta: string | null;
    lastLocation: string | null;
    lastUpdateAt: string | null;
    deliveredAt: string | null;
    goodQty: number | null;
    damagedQty: number | null;
    shortQty: number;
    deliveryRemarks: string | null;
    consigneeRemarks: string | null;
    /** Packages on the booking (good + damaged + missing must add up to it); null without material lines. */
    booked: number | null;
    photos: DeliveryPhoto[];
    tracking: {
      events: TrackEvent[];
      reachedPickup: boolean;
      reachedDrop: boolean;
      eta: string | null;
      promisedEta: string | null;
    };
    /** Trucks and drivers for a swap (on-hold loads only). */
    swapOptions: AssignOptions | null;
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

/** One row of the Home "Active shipments" table: the load summary plus tracking and document fields. */
export interface CarrierActiveRow extends LoadSummary {
  status: string;
  health: 'on-track' | 'at-risk' | 'delayed' | null;
  /** Truck and driver assigned but the pickup time has passed. */
  pickupMissed: boolean;
  pickupDueAt: string | null;
  /** Why the health rule flags it (backend insights/trip-health.ts). */
  reasons?: string[];
  /** At risk only because there was no location update for 12 hours or more. */
  noTracking: boolean;
  staleHours: number | null;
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
  /** The shipper's latest reason on this load (null = none). */
  shipperReason?: ReasonView | null;
}

/** Counts of this carrier's own active trips by the fixed health rule. */
export interface CarrierActiveStats {
  active: number;
  onTrack: number;
  atRisk: number;
  delayed: number;
  inTransit: number;
  inTransitOnTime: number;
  pickupMissed: number;
  avgDelayHours: number | null;
}

/** Carrier Home (`/carrier/home`) response. */
export interface CarrierHomeRes {
  activeStats: CarrierActiveStats;
  activeTrips: CarrierActiveRow[];
  stats: {
    openRequests: { count: number; firstClosesAt: string | null };
    freeTomorrow: { count: number; of: number };
    margin: { pct: number | null; floorPct: number; trips: number };
    activeShipments: { count: number; onTime: number };
    unbilled: { amount: number; trips: number };
    unpaid: { amount: number; trips: number };
    onRoad: number;
  };
  actions: CarrierAction[];
  actionsCount: number;
  active: LoadSummary[];
}

export type CarrierActionKind =
  | 'QUOTE_REQUEST'
  | 'ASSIGN_TRUCK'
  | 'UPLOAD_POD'
  | 'CREATE_INVOICE'
  | 'CLAIM_RESPONSE'
  | 'INVOICE'
  | 'DRIVER_ADVANCE'
  | 'EWB_MISSING'
  | 'EWB_EXPIRING'
  | 'EWB_VEHICLE_MISMATCH'
  | 'EWB_CANCEL_DUE';

/** One row of Home "Needs your action". Approve applies only when approvalId is set. */
export interface CarrierAction {
  id: string;
  kind: CarrierActionKind;
  ref: string;
  title: string;
  detail: string;
  amount: number | null;
  priority: 'urgent' | 'high' | 'normal';
  dueAt: string | null;
  waitingSince: string | null;
  href: string;
  cta: string;
  approvalId: string | null;
  ownRequest: boolean;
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

/** What the carrier adds when issuing the LR. */
export interface LrEntry {
  chargedWeightKg: number | null;
  branch: string | null;
  remarks: string | null;
}

export type LrSeries = {
  prefix: string;
  nextNumber: number;
  preview: string;
  inUse: boolean;
  /** Terms of carriage printed on the LR; null = the standard text in defaultTerms. */
  terms: string | null;
  defaultTerms: string;
} | null;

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
  transporterId: string;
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

/** A non-contract carrier's counter offer on a broadcast request. */
export interface CounterOffer {
  freight: number | null;
  additionalCharges: number | null;
  reason: string;
}

/** Offer block on the load page (sourcing modes). WATERFALL = older one-by-one offers. */
export interface LoadOffer {
  amount: number | null;
  /** The free truck and driver this company would use (offers only); null when none is free on the date. */
  suggested?: { truckNumber: string; driverName: string; reason: string } | null;
  noSuggestion?: NoSuggestion | null;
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
    /** Set when the carrier sent a counter offer; amount is freight + additional charges. */
    counter: CounterOffer | null;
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

// ---------- E-way bills ----------

/** An active e-way bill as printed on the LR. */
export interface LrEwayBill {
  number: string;
  validUntil: string | null;
  vehicleNo: string | null;
  invoiceNumber: string | null;
}

export type EwbStatus = 'PENDING' | 'ACTIVE' | 'CANCELLED' | 'EXPIRED' | 'VOID';
export type EwbSource = 'GENERATED' | 'FETCHED' | 'MANUAL';

export interface EwbVehicleChange {
  vehicleNo: string;
  reasonCode: string;
  remark: string | null;
  fromPlace: string | null;
  validUntil: string | null;
  changedAt: string;
}

export interface EwbBill {
  id: string;
  /** Made by the mock provider: not a valid e-way bill. */
  isMock?: boolean;
  number: string | null;
  status: EwbStatus;
  source: EwbSource;
  invoiceId: string | null;
  invoiceNumber: string | null;
  generatedAt: string | null;
  validUntil: string | null;
  vehicleNo: string | null;
  distanceKm: number | null;
  expiredNow: boolean;
  provider: string;
  extendCount: number;
  consolidatedId: string | null;
  cancelReasonCode: string | null;
  cancelRemark: string | null;
  cancelledAt: string | null;
  vehicles: EwbVehicleChange[];
  canCancel: boolean;
  canExtend: boolean;
  cancelNote: string | null;
}

export interface EwbRequirement {
  invoiceId: string | null;
  invoiceNumber: string | null;
  required: boolean | null;
  limit: number;
  reason: string;
}

export interface EwbInvoice {
  id: string;
  number: string;
  date: string | null;
  value: number | null;
  lines: number;
}

export interface EwbConsolidated {
  id: string;
  number: string;
  vehicleNo: string;
  status: string;
  generatedAt: string;
  ewayBills: { id: string; number: string | null }[];
}

export interface EwbList {
  requirement: { perInvoice: EwbRequirement[] };
  invoices: EwbInvoice[];
  ewayBills: EwbBill[];
  consolidated: EwbConsolidated[];
  actions: {
    canGenerate: boolean;
    canUpdateVehicle: boolean;
    vehicleMismatch: string[];
    truckNumber: string | null;
    override: { reason: string | null; at: string } | null;
  };
}

export interface EwbParty {
  gstin: string;
  name: string;
  addr1: string;
  place: string;
  pincode: string;
  stateCode: string;
}

export interface EwbPayload {
  docType: string;
  docNo: string;
  docDate: string;
  from: EwbParty;
  to: EwbParty;
  items: {
    name: string;
    hsn: string;
    quantity: number;
    uqc: string;
    taxable: number;
    cgstRate: number;
    sgstRate: number;
    igstRate: number;
    cessRate: number;
  }[];
  totals: { taxable: number; cgst: number; sgst: number; igst: number; cess: number; other: number; invoiceValue: number };
  distanceKm: number;
  transporterId: string;
  transporterName: string;
  vehicleNo: string | null;
  vehicleType: 'R' | 'O';
}

export interface EwbMissing {
  field: string;
  label: string;
  owner: 'SHIPPER' | 'CARRIER';
}

export interface EwbPreview {
  /** True when the active provider is the mock: the bill will not be valid. */
  mock?: boolean;
  payload: EwbPayload;
  missing: EwbMissing[];
  totalMismatch: number | null;
}

/** One day of one truck or driver on the availability page. */
export interface AvailCell {
  date: string;
  status: 'FREE' | 'BUSY' | 'BLOCKED' | 'INACTIVE' | 'LEAVE';
  note: string;
  tripId: string | null;
  tripNumber: string | null;
}
export interface AvailRow {
  id: string;
  status: AvailCell['status'];
  note: string;
  tripId: string | null;
  tripNumber: string | null;
  cells: AvailCell[];
}
/** `/carrier/fleet/availability` response. */
export interface FleetAvailability {
  at: string;
  days: string[];
  truckTypes: string[];
  counts: { trucksFree: number; trucks: number; driversFree: number; drivers: number };
  trucks: (AvailRow & { number: string; truckType: string; capacityKg: number | null; usualDriver: string | null })[];
  drivers: (AvailRow & { name: string; phone: string; licenceClass: string | null; licenceExpiry: string | null })[];
}

/** The app login made with a new driver: the one-time link, or why there is none. */
export type DriverAppLogin = { invitePath: string; phone: string } | { invitePath: null; reason: string };

/** After a driver was changed: the unused app link stopped, or an active login still has the old number. */
export type DriverAppNotice = { linkStopped: boolean; stillSignsInWith: string | null };
