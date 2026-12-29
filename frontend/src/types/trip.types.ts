import type { LocationParty } from '@/types/master.types';
import type { MaterialLine } from '@/types/booking.types';
import type { DeliveryCodeStatus, DeliveryPhoto } from '@/types/carrier.types';

export interface TripSummary {
  /** When the shipper expects the goods; `eta` on the detail is the latest arrival the carrier or driver reported. */
  expectedDeliveryAt?: string | null;
  /** Why it is delayed or at risk on time, from the server; null = neither. */
  riskReason?: string | null;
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
  /** The carrier answered with a counter offer; amount is freight + additional charges. */
  counter?: { freight: number | null; additionalCharges: number | null; reason: string } | null;
  includes?: string | null;
  truckTypeOffered?: string | null;
  canPickupAt?: string | null;
  validUntil?: string | null;
  transitDays?: number | null;
  note?: string | null;
  overBudget?: boolean;
  /** This shipper's own on-time rate with the carrier (last 180 days); null = no deliveries with you yet. */
  onTimePct?: number | null;
  /** "80% on time (4 of 5)" or "No history with you yet". */
  onTimeText?: string;
  /** Warnings from this shipper's own history with the carrier. */
  warnings?: string[];
  /** The server's suggestion among the open quotes (cheapest with no warnings), with a truthful reason. */
  suggested?: boolean;
  suggestedReason?: string | null;
}

/** One reason from a side of the shipment, or the carrier's reported problem. `text` is ready to show. */
export interface ReasonView {
  id: string;
  source: 'REASON' | 'PROBLEM';
  side: 'SHIPPER' | 'CARRIER';
  category: string;
  label: string;
  note: string | null;
  eta: string | null;
  createdAt: string;
  text: string;
}

export interface TripDetail extends TripSummary {
  /** Latest reason from each side; carrier = newer of its latest reason and open reported problem. */
  reasons?: { carrier: ReasonView | null; shipper: ReasonView | null };
  /** party: the consignor at the pickup and the consignee at the delivery (Master data > Locations). */
  pickup: { id: string; name: string; city: string; line1: string; party: LocationParty } | null;
  drop: { id: string; name: string; city: string; line1: string; party: LocationParty } | null;
  laneId: string | null;
  receiverContact: string | null;
  consignment: Consignment | null;
  /** Delivery code sent to the receiver at Reached drop. Never the code; devSms only in development without SMS. */
  deliveryCode: (DeliveryCodeStatus & { note: string | null; devSms: string | null }) | null;
  deliveryPhotos: DeliveryPhoto[];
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
  delivery: {
    at: string;
    goodQty: number | null;
    damagedQty: number | null;
    shortQty: number;
    remarks: string | null;
    consigneeRemarks: string | null;
    confirmedBy: DeliveryCodeStatus['confirmedBy'];
    booked: number | null;
  } | null;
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
  } | null;
  delays: { description: string; at: string }[];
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

/** Consignment terms chosen at booking and printed on the LR. */
export interface Consignment {
  deliveryType: string | null;
  freightTerms: string | null;
  riskType: string | null;
  insuranceNote: string | null;
}

/** One e-way bill of a shipment, as the shipper sees it (GET /trips/:id/eway). */
export interface ShipperEwb {
  id: string;
  /** Made by the mock provider: not a valid e-way bill. */
  isMock?: boolean;
  number: string | null;
  status: 'PENDING' | 'ACTIVE' | 'CANCELLED' | 'EXPIRED' | 'VOID' | string;
  source: 'GENERATED' | 'FETCHED' | 'MANUAL' | string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  generatedAt: string | null;
  validUntil: string | null;
  vehicleNo: string | null;
  distanceKm: number | null;
  /** Past its valid-until time but still shown as active for the 8-hour grace. */
  expiredNow: boolean;
}

export interface ShipperEwbList {
  ewayBills: ShipperEwb[];
  dataRequests: { at: string; invoiceId?: string; fields?: string[]; note?: string }[];
}

/** The tax fields of one cargo line (GET /trips/:id/goods-invoices). Numbers; null = not given. */
export interface LineTax {
  hsnCode: string | null;
  uqc: string | null;
  quantity: number | null;
  taxableValue: number | null;
  cgstRate: number | null;
  sgstRate: number | null;
  igstRate: number | null;
  cessRate: number | null;
  cgstAmount: number | null;
  sgstAmount: number | null;
  igstAmount: number | null;
  cessAmount: number | null;
}

export interface GoodsInvoiceView {
  id: string;
  number: string;
  date: string | null;
  value: number | null;
  otherValue: number | null;
  docType: string | null;
  supplyType: string;
  subSupplyType: string | null;
  transactionType: string | null;
  fromGstin: string | null;
  toGstin: string | null;
  /** A pending or active e-way bill exists: the data cannot change. */
  locked: boolean;
  materials: ({ id: string; name: string; packageQty: number; packageUnit: string; weightKg: number | null } & LineTax)[];
}

export interface GoodsInvoicesRes {
  pickupGstin: string | null;
  dropGstin: string | null;
  editable: boolean;
  invoices: GoodsInvoiceView[];
}
