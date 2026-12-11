export interface CarrierRef {
  id: string;
  name: string;
  status: string;
}
/** A carrier in the shipper's carrier master. */
export interface Carrier extends CarrierRef {
  phone: string | null;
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
  internalNote?: string | null;
  canEditIdentity: boolean;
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
  isActive: boolean;
  carriers: CarrierRef[];
}
export interface Address {
  id: string;
  name: string;
  city: string;
  line1: string;
  kind: string;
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

export type MasterTabId = 'carriers' | 'rate-cards' | 'lanes' | 'addresses' | 'consignees' | 'users';
export type AddressForm = {
  name: string;
  city: string;
  line1: string;
  kind: string;
  contactName: string;
  contactPhone: string;
  hours: string;
};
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
  internalNote: string;
};
export interface LaneForm {
  origin: string;
  destination: string;
  truckType: string;
  awardRule: string;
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

export type LoginStatus = 'NONE' | 'INVITED' | 'ACTIVE';

export interface Consignee {
  id: string;
  number: string;
  name: string;
  legalName: string | null;
  tradeName: string | null;
  businessType: string | null;
  gstRegType: string;
  gstin: string | null;
  pan: string | null;
  gstStateCode: string | null;
  cin: string | null;
  otherRegistration: string | null;
  designation: string | null;
  area: string | null;
  district: string | null;
  stateCode: string | null;
  paymentTerms: string | null;
  deliveryWindow: string | null;
  remarks: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  altPhone: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  deliveryNotes: string | null;
  defaultAddress: { id: string; name: string; city: string } | null;
  isActive: boolean;
  loginStatus: LoginStatus;
  logins: number;
  shipments: number;
}

export interface ConsigneeLogin {
  userId: string;
  name: string;
  email: string;
  status: 'INVITED' | 'ACTIVE' | string;
  invitePath: string | null;
}

/** GET /consignees/:id: the row, with the people who can sign in and the latest shipments. */
export type ConsigneeFull = Omit<Consignee, 'logins'> & {
  logins: ConsigneeLogin[];
  locations: ConsigneeLocation[];
  contacts: ConsigneeContact[];
  recentShipments: { id: string; number: string; status: string; pickupDate: string | null; dropCity: string | null }[];
};

/** One delivery location of a consignee (a saved drop address). */
export interface ConsigneeLocation {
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
  isActive: boolean;
}

export interface ConsigneeContact {
  id: string;
  role: 'RECEIVING' | 'ACCOUNTS' | 'OTHER';
  name: string;
  designation: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
}

/** Same PAN under another GSTIN: one company, several registrations. Shown as a notice, never refused. */
export interface PossibleDuplicate {
  id: string;
  number: string;
  name: string;
}

export type ConsigneeForm = {
  name: string;
  legalName: string;
  tradeName: string;
  businessType: string;
  gstRegType: string;
  gstin: string;
  pan: string;
  cin: string;
  otherRegistration: string;
  designation: string;
  area: string;
  district: string;
  paymentTerms: string;
  deliveryWindow: string;
  remarks: string;
  contactName: string;
  email: string;
  phone: string;
  altPhone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  country: string;
  postalCode: string;
  deliveryNotes: string;
  defaultAddressId: string;
};
