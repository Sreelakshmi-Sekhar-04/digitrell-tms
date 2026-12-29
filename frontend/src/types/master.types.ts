export interface CarrierRef {
  id: string;
  name: string;
  status: string;
}
/** A carrier in the shipper's carrier master. */
export interface Carrier extends CarrierRef {
  phone: string | null;
  /** Derived: CONTRACT when a rate card with this shipper has not ended. */
  relationship?: 'CONTRACT' | 'NON_CONTRACT';
  /** Non-contract only: the carrier had a rate card, but it expired. */
  contractEnded?: boolean;
  contactName: string | null;
  contactPhone: string | null;
  email: string | null;
  city: string | null;
  address: string | null;
  gstin: string | null;
  pan: string | null;
  notes: string | null;
  isActive: boolean;
  approvedLanes: number;
  rateCard: { rates: number; validTo: string | null; daysToExpiry?: number | null; expiringSoon?: boolean } | null;
  /** Shipper-only; never shown to the carrier. */
  freightPoNumber?: string | null;
  priority?: 'PREFERRED' | 'NORMAL' | 'BACKUP';
  /** Most shipments per calendar month across all routes; null = no limit. */
  monthlyShipmentLimit?: number | null;
  internalNote?: string | null;
  canEditIdentity: boolean;
  /** Only while the carrier has not joined: waiting for DigitRell approval, or approved and invited. */
  joinState?: 'AWAITING_APPROVAL' | 'INVITED' | null;
}
export interface RateLine {
  id?: string;
  origin: string;
  destination: string;
  truckType: string;
  rate: number | null;
  detentionPerDay: number | null;
  /** Free waiting hours at plant / consignee before detention starts. */
  freeHours?: number | null;
  transitDays: number | null;
}
export interface RateCard {
  id: string;
  carrier: CarrierRef;
  validFrom: string | null;
  validTo: string | null;
  validity: 'CURRENT' | 'NOT_STARTED' | 'EXPIRED';
  /** Whole days until the end date (negative once expired); null when open-ended. */
  daysToExpiry?: number | null;
  /** A current card ending within 30 days. */
  expiringSoon?: boolean;
  notes: string | null;
  updatedAt: string;
  lines: RateLine[];
}
export interface Lane {
  id: string;
  origin: string;
  destination: string;
  truckType: string;
  awardRule: string;
  /** Road distance in km, printed on the LR. */
  distanceKm: number | null;
  isActive: boolean;
  carriers: CarrierRef[];
}
export interface Address {
  id: string;
  name: string;
  city: string;
  line1: string;
  kind: string;
  /** Company / consignee at this location; null on locations saved before it was asked. */
  consigneeName: string | null;
  gstin: string | null;
  state: string | null;
  pincode: string | null;
  contactName: string | null;
  contactPhone: string | null;
  hours: string | null;
  isActive: boolean;
}
export interface TeamUser {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  approvalLimit: number | null;
  language: string;
  isActive: boolean;
  status: 'ACTIVE' | 'INVITED' | 'INACTIVE';
}

/** One row of the rate card form; `key` is a React key only and never sent. */
export interface RateLineForm {
  key: number;
  origin: string;
  destination: string;
  truckType: string;
  rate: string;
  detentionPerDay: string;
  freeHours: string;
  transitDays: string;
}
export interface RateCardForm {
  carrierId: string;
  validFrom: string;
  validTo: string;
  notes: string;
  lines: RateLineForm[];
}

export type UserForm = {
  name: string;
  phone: string;
  email: string;
  role: string;
  approvalLimit: string;
  language: string;
};

export type MasterTabId = 'carriers' | 'rate-cards' | 'capacity' | 'lanes' | 'addresses' | 'users';

/** A contract carrier's capacity commitment, with what is allocated in the period shown (GET /capacity-commitments). */
export interface CapacityCommitment {
  id: string;
  carrierId: string;
  carrierName: string;
  origin: string;
  destination: string;
  truckType: string;
  bodyType: string | null;
  unit: 'TRUCKS' | 'SHIPMENTS';
  period: 'DAILY' | 'WEEKLY' | 'MONTHLY';
  minQty: number;
  maxQty: number;
  validFrom: string;
  validTo: string;
  allowExtra: boolean;
  status: 'CURRENT' | 'NOT_STARTED' | 'EXPIRED';
  tracking: { from: string; to: string; minQty: number; committed: number; allocated: number; remaining: number };
}

export type CapacityForm = {
  carrierId: string;
  origin: string;
  destination: string;
  truckType: string;
  bodyType: string;
  unit: string;
  period: string;
  minQty: string;
  maxQty: string;
  validFrom: string;
  validTo: string;
  allowExtra: boolean;
};
export type AddressForm = {
  name: string;
  kind: string;
  consigneeName: string;
  gstin: string;
  contactName: string;
  contactPhone: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
};

/** The company at a location (consignor at a pickup, consignee at a delivery), as trips and loads show it. */
export interface LocationParty {
  name: string | null;
  gstin: string | null;
  line1: string;
  city: string;
  state: string | null;
  pincode: string | null;
  contactName: string | null;
  contactPhone: string | null;
}
export type CarrierForm = {
  name: string;
  phone: string;
  contactName: string;
  contactPhone: string;
  email: string;
  city: string;
  address: string;
  gstin: string;
  pan: string;
  notes: string;
  isActive: boolean;
  freightPoNumber: string;
  priority: string;
  /** Whole shipments per month as typed; empty = no limit. */
  monthlyShipmentLimit: string;
  internalNote: string;
};
export interface LaneForm {
  origin: string;
  destination: string;
  truckType: string;
  awardRule: string;
  distanceKm: string;
  carrierIds: string[];
  isActive: boolean;
}

/** Bulk upload settings for one master-data tab. */
export interface MasterBulkConfig {
  base: string;
  noun: string;
  plural: string;
  columns: string[];
}
