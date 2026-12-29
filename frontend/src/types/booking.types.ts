import type { Consignment, LineTax } from '@/types/trip.types';
/** One cargo line as typed in the form: everything is a string until it is sent. */
export interface MaterialRow {
  name: string;
  packageQty: string;
  packageUnit: string;
  length: string;
  width: string;
  height: string;
  dimUnit: string;
  /** For the LR and e-way bill (optional; old drafts may lack them). */
  weightKg?: string;
  invoiceNo?: string;
  invoiceDate?: string;
  invoiceValue?: string;
  /** E-way bill details (optional; old drafts may lack them). Rates and amounts are typed as strings. */
  hsnCode?: string;
  uqc?: string;
  quantity?: string;
  taxableValue?: string;
  /** Screen helper, never sent: the GST slab picked, which fills the rate fields. */
  gstSlab?: string;
  cgstRate?: string;
  sgstRate?: string;
  igstRate?: string;
  cessRate?: string;
  cgstAmount?: string;
  sgstAmount?: string;
  igstAmount?: string;
  cessAmount?: string;
  /** Invoice header fields; shared by every line with the same invoice number. */
  docType?: string;
  supplyType?: string;
  subSupplyType?: string;
  transactionType?: string;
}

/** One cargo line as the API returns it. */
export interface MaterialLine {
  name: string;
  packageQty: number;
  packageUnit: string;
  dimensions: { length: number; width: number; height: number; unit: string } | null;
  weightKg?: number | null;
  invoice?: { number: string; date: string | null; value: number | null } | null;
  tax?: LineTax | null;
}

export interface BookingForm {
  pickupAddressId: string;
  dropAddressId: string;
  pickupDate: string;
  /** When the truck must be at the plant: YYYY-MM-DDTHH:mm (India time). */
  reportingAt: string;
  /** Page only, never sent: the "HH:mm" that was filled from the route's history. */
  autoTime?: string;
  /** Page only, never sent: the only eligible carrier, ticked for the shipper, and one they unticked. */
  autoCarrierId?: string;
  declinedCarrierId?: string;
  /** When the goods should reach the drop, only when the shipper set it: '' = the suggestion, which follows the pickup. */
  expectedDeliveryAt: string;
  deliveryOrderNo: string;
  truckType: string;
  /** Body type from the master list (Open, Container, Reefer...); '' = not given. */
  bodyType: string;
  materials: MaterialRow[];
  /** Oversized or dimension-sensitive cargo: every material then needs its dimensions. */
  oversized: boolean;
  /** Weight as typed, in `weightUnit`; sent to the API converted to tonnes. */
  weight: string;
  weightUnit: WeightUnit;
  receiverName: string;
  receiverPhone: string;
  notes: string;
  /** Consignment terms for the LR; '' = the policy default (old drafts may lack them). */
  deliveryType?: string;
  freightTerms?: string;
  riskType?: string;
  insuranceNote?: string;
  /** Optional budget in rupees, as typed (Indian grouping). */
  budget: string;
  /** How to find a carrier; '' until chosen. */
  sourcingMode: SourcingMode | '';
  /** CONTRACT: the ticked carriers. */
  carrierIds: string[];
  /** BROADCAST: hours carriers have to quote; '' = the policy default. */
  quoteWindowHours: string;
}
export interface RecentBooking {
  pickupAddressId: string;
  dropAddressId: string;
  lane: string;
  pickupName: string;
  dropName: string;
  truckType: string;
  bodyType?: string | null;
  material: string;
  materials?: MaterialLine[];
  oversized?: boolean;
  weightTonnes: number | null;
  lastBooked: string;
  /** Template card (GET /bookings/recent): the shipment it was made from, its carrier and method, how often booked. */
  id?: string;
  number?: string;
  pickupCity?: string;
  dropCity?: string;
  sourcingMode?: SourcingMode | null;
  carrierId?: string | null;
  carrierName?: string | null;
  /** The usual reporting time of this kind of shipment (HH:mm, India). */
  usualTime?: string | null;
  times?: number;
}

/** The user's usual goods, routes and time (GET /bookings/suggestions); empty lists without history. */
export interface BookingHabitsData {
  goods: {
    material: string;
    packageUnit: string | null;
    packageQty: number | null;
    weightTonnes: number | null;
    times: number;
  }[];
  routes: {
    pickupAddressId: string;
    dropAddressId: string;
    pickupName: string;
    dropName: string;
    lane: string;
    truckType: string | null;
    lastTime?: string | null;
    times: number;
  }[];
  usualTime: string | null;
}
export type SourcingMode = 'CONTRACT' | 'BROADCAST';

/** A carrier on contract for this lane (lane-info), with its score and budget flag. */
export interface ContractCarrier {
  id: string;
  name: string;
  rate: number;
  rateCardLineId: string;
  transitDays: number | null;
  /** This shipper's own on-time rate with the carrier (last 180 days); null = no deliveries yet. */
  onTimePct: number | null;
  /** "80% on time (4 of 5)" or "No history with you yet". */
  onTimeText: string;
  recommended: boolean;
  reason: string | null;
  overBudget: boolean;
  /** The delivery time a booking with this carrier would suggest. */
  suggestedDeliveryAt?: string;
  /** Room left on its capacity commitment for this lane, vehicle and period; null = no commitment (older servers: absent). */
  capacity?: CarrierCapacity | null;
  /** This shipper's own record with the carrier: warnings that crossed a threshold; 0 shipments = new carrier. */
  history?: CarrierHistory | null;
}

/** Worked out from this shipper's own trips with the carrier only. */
export interface CarrierHistory {
  shipments: number;
  onTime?: { delivered: number; onTime: number; pct: number | null };
  onTimeText?: string;
  warnings: { code: string; text: string }[];
}

/** A contract carrier's capacity commitment as it stands for a booking's pickup day. */
export interface CarrierCapacity extends CapacityLimit {
  /** Which limit runs out first: the lane and vehicle commitment, or the monthly total for the carrier. */
  source?: 'ROUTE' | 'TOTAL';
  /** The shipper's monthly total for the carrier (all routes), when set. */
  monthly?: CapacityLimit | null;
  /** The lane and vehicle commitment, when there is one. */
  route?: CapacityLimit | null;
}

export interface CapacityLimit {
  unit: 'TRUCKS' | 'SHIPMENTS' | string;
  period: 'DAILY' | 'WEEKLY' | 'MONTHLY' | string;
  from: string;
  to: string;
  committed: number;
  allocated: number;
  remaining: number;
  /** Used up, but the commitment allows extra: still offered. */
  extra: boolean;
  /** Used up: not offered. */
  full: boolean;
  /** Monthly total only: offers waiting for the carrier, counted once accepted. */
  openOffers?: number;
}

/** An older (waterfall) carrier row, still returned by the preview when no mode is sent. */
export interface OfferCarrier {
  id: string;
  name: string;
  rate: number;
  transitDays: number | null;
  sequence: number;
  offeredFirst: boolean;
}

export interface BookingPreview {
  mode: SourcingMode | null;
  /** Consignment terms for the LR after policy defaults (older servers may leave it out). */
  consignment?: Consignment;
  respondHours: number;
  respondBy: string;
  expectedDeliveryAt?: string;
  /** The server filled the delivery time in. */
  deliverySuggested?: boolean;
  budget: number | null;
  warnings: { code: 'OVER_BUDGET'; budget?: number; carriers: string[] }[];
  /** Usual carriers left out because they have no free truck and driver that day. */
  leftOut?: number;
  /** Free trucks at the carriers being asked, for the chosen truck type and day. */
  availability?: {
    carriers: { id: string; name: string; fleet: FleetState; freeCount: number | null }[];
    text: string;
  };
  /** CONTRACT */
  offeredTo?: { id: string; name: string; rate: number; transitDays: number | null }[];
  /** BROADCAST */
  broadcastCount?: number;
  contractCount?: number;
  notJoined?: number;
  /** No mode (waterfall) */
  carriers?: OfferCarrier[];
  offeredFirst?: OfferCarrier;
}
export interface LaneInfo {
  ready: boolean;
  route?: { origin: string; destination: string; truckType: string };
  /**
   * `unfree`: contract carriers left out because they have no free truck and driver on the day.
   * `full`: contract carriers left out because their capacity commitment for the period is used up.
   */
  contract: {
    carriers: ContractCarrier[];
    unfree?: string[];
    away?: string[];
    full?: { id: string; name: string; capacity: CarrierCapacity }[];
  };
  broadcast: { count: number; contractCount: number; notJoined: number; suggestedDeliveryAt?: string };
  /** The delivery time suggested for this route, truck and pickup. */
  suggestedDeliveryAt?: string | null;
  noContractRate?: boolean;
  /** Every contract carrier on this route is at full capacity for the period. */
  noCapacity?: boolean;
  message?: string | null;
  /** Usual carriers left out: no free truck or driver on the day. */
  leftOut?: number;
  /** Carriers exist for the route but none is free that day: the message and the nearest free days (YYYY-MM-DD). */
  unavailable?: { message: string; freeDays: string[]; field?: 'weightTonnes' } | null;
}
/** The trip a confirmed booking returns. */
export interface BookedTrip {
  id: string;
  number: string;
  sourcingMode: SourcingMode | null;
  quoteDeadline: string;
  carriersInLine?: number;
  /** CONTRACT: an array; waterfall: the first carrier. */
  offeredTo?: { name: string; rate: number } | { id: string; name: string; rate: number }[];
  /** BROADCAST */
  carriersInvited?: number;
  notJoined?: number;
  leftOut?: number;
}

/** Units the booking form accepts for weight. */
export type WeightUnit = 't' | 'kg' | 'lb';

// ---------- method first and route availability ----------

/** State of one truck type at one carrier. */
export type FleetState = 'FREE' | 'NONE_FREE' | 'NO_TRUCK' | 'UNKNOWN';

/** One contract (the shipper's rate card with a carrier), GET /bookings/contracts. */
export interface ContractSummary {
  id: string;
  carrierId: string;
  carrierName: string;
  validFrom: string | null;
  validTo: string | null;
  startsLater: boolean;
  expiringSoon: boolean;
  routeCount: number;
  truckTypes: string[];
  routes: { origin: string; destination: string; truckTypes: string[]; rateFrom: number }[];
}

export interface AvailabilityTruck {
  truckType: string;
  capacity: string | null;
  rate: number | null;
  transitDays: number | null;
  fleet: FleetState;
  freeCount: number | null;
  matches: boolean;
}

export interface AvailabilityCarrier {
  id: string;
  name: string;
  selected: boolean;
  onContract: boolean;
  onLane: boolean;
  trucks: AvailabilityTruck[];
  fleet: FleetState;
  freeCount: number | null;
}

/** GET /bookings/route-availability (and the chat's /assistant/guide/route-availability). */
export interface RouteAvailabilityData {
  ready: boolean;
  mode: SourcingMode;
  route: { origin: string; destination: string } | null;
  date: string;
  dateChosen: boolean;
  carriers: AvailabilityCarrier[];
  otherContracts: AvailabilityCarrier[];
  uncovered: { id: string; name: string; reason: string }[];
  summary: {
    carriers: number;
    withMatchingTruck: number;
    withFreeTruck: number;
    freeTrucks: number;
    unknownFleet: number;
  };
  message: string | null;
  otherMode: { mode: SourcingMode; carriers: number } | null;
  alternatives: { origin: string; destination: string; carriers: number; truckTypes: string[] }[];
  notes: string[];
}
