/** One cargo line as typed in the form: everything is a string until it is sent. */
export interface MaterialRow {
  name: string;
  packageQty: string;
  packageUnit: string;
  length: string;
  width: string;
  height: string;
  dimUnit: string;
}

/** One cargo line as the API returns it. */
export interface MaterialLine {
  name: string;
  packageQty: number;
  packageUnit: string;
  dimensions: { length: number; width: number; height: number; unit: string } | null;
}

export interface BookingForm {
  pickupAddressId: string;
  dropAddressId: string;
  pickupDate: string;
  /** When the truck must be at the plant: YYYY-MM-DDTHH:mm (India time). */
  reportingAt: string;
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
  /** Optional consignee from the master; '' = none. The label is only for display. */
  consigneeId: string;
  consigneeLabel: string;
  /** Optional receiving contact of that consignee; '' = none. */
  consigneeContactId: string;
  receiverName: string;
  receiverPhone: string;
  notes: string;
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
  deliveryOrderNo?: string | null;
}
export type SourcingMode = 'CONTRACT' | 'BROADCAST';

/** A carrier on contract for this lane (lane-info), with its score and budget flag. */
export interface ContractCarrier {
  id: string;
  name: string;
  rate: number;
  rateCardLineId: string;
  transitDays: number | null;
  onTimePct: number | null;
  acceptPct: number | null;
  score: number;
  recommended: boolean;
  reason: string | null;
  overBudget: boolean;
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
  respondHours: number;
  respondBy: string;
  budget: number | null;
  warnings: { code: 'OVER_BUDGET'; budget?: number; carriers: string[] }[];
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
  contract: { carriers: ContractCarrier[] };
  broadcast: { count: number; contractCount: number; notJoined: number };
  noContractRate?: boolean;
  message?: string | null;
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
}

/** Units the booking form accepts for weight. */
export type WeightUnit = 't' | 'kg' | 'lb';
