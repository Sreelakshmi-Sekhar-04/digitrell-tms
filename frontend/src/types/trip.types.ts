export interface TripSummary {
  id: string;
  number: string;
  status: string;
  group: string;
  origin: string | null;
  destination: string | null;
  material: string | null;
  weightTonnes: number | null;
  truckType: string | null;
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
