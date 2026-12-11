import type { MaterialLine } from '@/types/booking.types';

export interface TripSummary {
  id: string;
  number: string;
  status: string;
  group: string;
  origin: string | null;
  destination: string | null;
  /** Summary of the material names; old shipments have only this. */
  material: string | null;
  /** One line per material, in booking order (empty on shipments booked before quantities were kept). */
  materials?: MaterialLine[];
  oversized?: boolean;
  weightTonnes: number | null;
  truckType: string | null;
  bodyType?: string | null;
  pickupDate: string | null;
  /** When the truck must be at the plant. */
  reportingAt?: string | null;
  deliveryOrderNo?: string | null;
  carrier: string | null;
  amount: number | null;
  nextStep: string;
  createdAt: string;
}

/** One carrier in the offer list, in offer order, with its fixed contract rate. */
export interface QuoteRow {
  id: string;
  carrierId: string;
  carrier: string;
  carrierStatus: string;
  sequence: number | null;
  status:
    | 'QUEUED'
    | 'REQUESTED'
    | 'ACCEPTED'
    | 'AWARDED'
    | 'DECLINED'
    | 'EXPIRED'
    | 'REJECTED_BY_SHIPPER'
    | 'WITHDRAWN'
    | 'QUOTED'
    | 'LOST';
  statusLabel: string;
  amount: number | null;
  offeredAt: string | null;
  respondBy: string | null;
  answeredAt: string | null;
  declineReason: string | null;
  isWinner: boolean;
  /** From a rate card: the carrier's fixed contract rate. */
  isContract?: boolean;
  includes?: string | null;
  truckTypeOffered?: string | null;
  canPickupAt?: string | null;
  validUntil?: string | null;
  transitDays?: number | null;
  note?: string | null;
  overBudget?: boolean;
  onTimePct?: number | null;
  acceptPct?: number | null;
  /** Recommendation score of an answered quote (server-side). */
  score?: number | null;
}

export type ReportSource = 'CARRIER' | 'DRIVER';

/** A delivery location or the pickup place (a saved address). */
export interface TripPlace {
  id: string;
  name: string;
  line1: string;
  line2: string | null;
  area: string | null;
  city: string;
  district: string | null;
  state: string | null;
  postalCode: string | null;
  contactName: string | null;
  contactPhone: string | null;
  instructions: string | null;
}

export interface TripConsignee {
  id: string;
  number: string;
  name: string;
  legalName: string | null;
  gstRegType: string;
  gstin: string | null;
  pan: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  line1: string | null;
  line2: string | null;
  area: string | null;
  city: string | null;
  district: string | null;
  state: string | null;
  postalCode: string | null;
  /** The chosen delivery location (the shipment's drop). */
  deliveryLocation: TripPlace | null;
  /** The chosen receiving contact. */
  contact: { id: string; role: string; name: string; designation: string | null; phone: string | null; email: string | null } | null;
}

/** The sender: the shipper company and the pickup place. */
export interface TripConsignor {
  name: string;
  gstin: string | null;
  pan: string | null;
  address: string | null;
  pickup: TripPlace | null;
}

export interface TripPod {
  id: string;
  status: 'PENDING_VERIFICATION' | 'APPROVED' | 'REJECTED';
  uploadedAt: string;
  uploadedBy: string | null;
  remarks: string | null;
  pages: { fileId: string; name: string; url: string }[];
  verifiedAt: string | null;
  verifiedBy: string | null;
  rejectReason: string | null;
}

/** What the consignee confirmed on receiving the goods; separate from the driver's Delivered. */
export interface TripReceipt {
  outcome: string;
  label: string;
  receivedAt: string | null;
  expectedQty: number | null;
  unit: string | null;
  receivedQty: number | null;
  shortQty: number | null;
  damagedQty: number | null;
  wrongQty: number | null;
  /** Expected minus received; null when either is unknown. */
  differenceQty: number | null;
  receiverName: string | null;
  receiverContact: string | null;
  onBehalf: boolean;
  discrepancyStatus: 'OPEN' | 'RESOLVED' | null;
  resolvedAt?: string | null;
  resolvedBy?: string | null;
  resolutionNote?: string | null;
  remarks: string | null;
  rejectReason: string | null;
  confirmedAt: string | null;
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

export interface ConsigneeHistoryRow {
  action: 'CONSIGNEE_ASSIGNED' | 'CONSIGNEE_CHANGED' | 'CONSIGNEE_REMOVED';
  from: string | null;
  to: string | null;
  by: string;
  reason: string | null;
  at: string;
}

export interface TripDetail extends TripSummary {
  pickup: { id: string; name: string; city: string; line1: string } | null;
  drop: { id: string; name: string; city: string; line1: string } | null;
  laneId: string | null;
  receiverContact: string | null;
  reference: string | null;
  notes: string | null;
  quoteDeadline: string | null;
  quotesClosedAt: string | null;
  noQuotes: boolean;
  awardedAt: string | null;
  noCarrierAccepted: boolean;
  /** null = older one-by-one trips. */
  sourcingMode?: 'CONTRACT' | 'BROADCAST' | null;
  budget?: number;
  canBroadcast?: boolean;
  canAward?: boolean;
  /** An award waiting for approval (above the chooser's approval limit); the trip stays open. */
  awardPending?: { approvalId: string; quoteId: string; carrier: string | null; amount: number | null } | null;
  dateLocked?: boolean;
  canApprove?: boolean;
  quotes: QuoteRow[];
  activity: { at: string; actor: string; action: string; text: string }[];
  truck: { number: string; driverName: string | null; driverPhone: string | null } | null;
  eta: string | null;
  lastLocation: string | null;
  lastUpdateAt: string | null;
  delivery: { at: string; goodQty: number | null; damagedQty: number | null; remarks: string | null } | null;
  pod: {
    rule: 'DIGITAL' | 'HARD_COPY' | 'BOTH';
    photo: boolean;
    accepted: boolean;
    hardCopy: boolean;
    readyToBill: boolean;
    readyToPay: boolean;
    acceptedAt: string | null;
    hardCopyAt: string | null;
  };
  documents: {
    id: string;
    kind: 'LR' | 'EWAY_BILL' | 'POD' | string;
    number: string | null;
    validUntil: string | null;
    fileUrl: string | null;
    at: string;
  }[];
  claims: {
    id: string;
    number: string;
    kind: string;
    qty: number;
    unitValue: number;
    amount: number;
    description: string;
    status: 'AWAITING_HEAD' | 'HEAD_REJECTED' | 'RAISED' | 'ACCEPTED' | 'DISPUTED' | 'WITHDRAWN';
    carrierNote: string | null;
    at: string;
  }[];
  acceptedClaims: number;
  invoice: {
    id: string;
    number: string;
    status: 'RECEIVED' | 'APPROVED' | 'PAID' | 'QUERIED';
    freight: number;
    detention: number;
    claimDeduction: number;
    total: number;
    dueDate: string;
    queryReason: string | null;
    approvedAt: string | null;
    paidAt: string | null;
    paymentMode: string | null;
    paymentRef: string | null;
    receivedAt: string;
    checks: { label: string; ok: boolean; detail: string }[];
    needsApproval: boolean;
    aboveThreshold: boolean;
  } | null;
  paymentApprovalAbove: number;
  /** Rules page flags, informational only (nothing is blocked by them). */
  hardCopyRequiredBeforePayment?: boolean;
  hardCopyPodForPayment?: boolean;
  paymentTermsDays?: number;
  freeWaitingHours?: number;
  cancel: { allowed: boolean; roleOnly: boolean; reason: string | null; consequences: string[] };
  edit: { load: boolean; extras: boolean; requotes: boolean };
  exception: {
    id: string;
    kind: string;
    description: string;
    status: 'OPEN' | 'AWAITING_SHIPPER' | 'APPROVED' | 'REJECTED';
    proposal: {
      fix: string;
      label: string;
      newEta: string | null;
      extraCost: number;
      payer: 'CARRIER' | 'SHIPPER';
    } | null;
    decisionReason: string | null;
    at: string;
    /** Who reported it; drivers report from the road. */
    source?: ReportSource;
    location?: string | null;
  } | null;
  delays: { description: string; at: string; source?: ReportSource; location?: string | null }[];
  consignor: TripConsignor | null;
  consignee: TripConsignee | null;
  receipt: TripReceipt | null;
  receiptFiles: { id: string; name: string; mimeType: string; url: string }[];
  /** What the shipment says was sent, for the receipt form. */
  expected: { expectedQty: number | null; unit: string | null };
  canRecordReceipt: boolean;
  driverHistory: DriverHistoryRow[];
  /** Who set or changed the consignee, oldest first. */
  consigneeHistory?: ConsigneeHistoryRow[];
  cancelled: { at: string; reason: string | null } | null;
}

/** Props every trip panel takes: the trip, and a callback to reload it after an action. */
export type TripPanelProps = { trip: TripDetail; onChanged: () => void };

export type TripTab = 'all' | 'action' | 'transit' | 'delivered' | 'closed';
export interface TripListRes {
  trips: TripSummary[];
  page: number;
  pageSize: number;
  total: number;
  counts: Record<TripTab, number>;
}
