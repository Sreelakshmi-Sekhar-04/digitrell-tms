// Mirrors backend/src/constants/master.constants.ts. Keep the two in step.
import type { AddressForm, CarrierForm, ConsigneeForm, LaneForm, MasterBulkConfig, MasterTabId, UserForm } from '@/types/master.types';

// Truck types and body types come from the API (useVehicleTypes), not from a list here.

export const ADDRESS_KIND_LABELS: Record<string, string> = { PICKUP: 'Pickup', DROP: 'Drop', BOTH: 'Pickup and drop' };

export const AWARD_RULE_LABELS: Record<string, string> = {
  ASK: 'Ask me',
  AUTO_LOWEST: 'Lowest within budget, automatic',
};

export const ROLE_OPTIONS = [
  { value: 'BOOKING_EXECUTIVE', label: 'Booking executive', help: 'Creates shipments, tracks them. Cannot approve.' },
  { value: 'APPROVER', label: 'Approver', help: 'Approves awards, fixes and claims up to a limit.' },
  { value: 'ACCOUNTS_PAYABLE', label: 'Accounts payable', help: 'Approves and pays invoices up to a limit.' },
  { value: 'LOGISTICS_HEAD', label: 'Logistics head', help: 'Everything above, plus users, lanes and policies.' },
] as const;

export const ROLES_WITH_LIMIT = ['LOGISTICS_HEAD', 'APPROVER', 'ACCOUNTS_PAYABLE'];

export const LANGUAGE_LABELS: Record<string, string> = {
  en: 'English',
  hi: 'Hindi',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  mr: 'Marathi',
};

export const EMPTY_USER_FORM: UserForm = {
  name: '',
  phone: '',
  email: '',
  role: '',
  approvalLimit: '',
  language: 'en',
};

/** Master data tabs, in the order they are set up: carriers, their rates, the lanes they are approved on, then addresses and people. */
export const MASTER_TABS: { id: MasterTabId; label: string; add: string }[] = [
  { id: 'carriers', label: 'Carriers', add: 'carrier' },
  { id: 'rate-cards', label: 'Rate cards', add: 'rate card' },
  { id: 'lanes', label: 'Lanes', add: 'lane' },
  { id: 'addresses', label: 'Addresses', add: 'address' },
  { id: 'consignees', label: 'Consignees', add: 'consignee' },
  { id: 'users', label: 'Users and roles', add: 'user' },
];

export const EMPTY_ADDRESS_FORM: AddressForm = {
  name: '',
  city: '',
  line1: '',
  kind: '',
  contactName: '',
  contactPhone: '',
  hours: '',
};
export const EMPTY_CARRIER_FORM: CarrierForm = {
  name: '',
  phone: '',
  contactName: '',
  contactPhone: '',
  email: '',
  city: '',
  address: '',
  gstin: '',
  pan: '',
  notes: '',
  isActive: true,
  freightPoNumber: '',
  priority: 'NORMAL',
  internalNote: '',
};
export const EMPTY_LANE_FORM: LaneForm = {
  origin: '',
  destination: '',
  truckType: '',
  awardRule: 'ASK',
  carrierIds: [],
  isActive: true,
};

/** Tabs that offer bulk upload, and the columns shown in the check table. */
export const MASTER_BULK: Partial<Record<MasterTabId, MasterBulkConfig>> = {
  carriers: { base: '/carriers/bulk', noun: 'carrier', plural: 'carriers', columns: ['name', 'phone'] },
  'rate-cards': {
    base: '/rate-cards/bulk',
    noun: 'rate card',
    plural: 'rate cards',
    columns: ['carrier', 'origin', 'destination'],
  },
  lanes: { base: '/lanes/bulk', noun: 'lane', plural: 'lanes', columns: ['origin', 'destination', 'truckType'] },
  addresses: { base: '/addresses/bulk', noun: 'address', plural: 'addresses', columns: ['name', 'city', 'kind'] },
};

export const GST_REG_TYPE_OPTIONS = [
  { value: 'REGULAR', label: 'Regular' },
  { value: 'COMPOSITION', label: 'Composition' },
  { value: 'SEZ', label: 'SEZ' },
  { value: 'UNREGISTERED', label: 'Unregistered (no GSTIN)' },
];

export const CONTACT_ROLE_LABEL: Record<string, string> = {
  RECEIVING: 'Receiving',
  ACCOUNTS: 'Accounts',
  OTHER: 'Other',
};

export const EMPTY_CONSIGNEE_FORM: ConsigneeForm = {
  name: '',
  legalName: '',
  tradeName: '',
  businessType: '',
  gstRegType: 'REGULAR',
  gstin: '',
  pan: '',
  cin: '',
  otherRegistration: '',
  designation: '',
  area: '',
  district: '',
  paymentTerms: '',
  deliveryWindow: '',
  remarks: '',
  contactName: '',
  email: '',
  phone: '',
  altPhone: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  country: 'India',
  postalCode: '',
  deliveryNotes: '',
  defaultAddressId: '',
};

export const LOGIN_STATUS_UI: Record<string, { label: string; tone: 'neutral' | 'progress' | 'success' }> = {
  NONE: { label: 'No login', tone: 'neutral' },
  INVITED: { label: 'Invited', tone: 'progress' },
  ACTIVE: { label: 'Active', tone: 'success' },
};
