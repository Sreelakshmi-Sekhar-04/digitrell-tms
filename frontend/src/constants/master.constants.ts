// Mirrors backend/src/constants/master.constants.ts. Keep the two in step.
import type {
  AddressForm,
  CapacityForm,
  CarrierForm,
  LaneForm,
  MasterBulkConfig,
  MasterTabId,
  UserForm,
} from '@/types/master.types';

// Truck types and body types come from the API (useVehicleTypes), not from a list here.

export const ADDRESS_KIND_LABELS: Record<string, string> = { PICKUP: 'Pickup', DROP: 'Delivery', BOTH: 'Both' };

/** Same list as the server (constants/master.constants.ts INDIAN_STATES): states and UTs with their GST state codes. */
export const INDIAN_STATES: readonly { name: string; gst: readonly string[] }[] = [
  { name: 'Andaman and Nicobar Islands', gst: ['35'] },
  { name: 'Andhra Pradesh', gst: ['37', '28'] },
  { name: 'Arunachal Pradesh', gst: ['12'] },
  { name: 'Assam', gst: ['18'] },
  { name: 'Bihar', gst: ['10'] },
  { name: 'Chandigarh', gst: ['04'] },
  { name: 'Chhattisgarh', gst: ['22'] },
  { name: 'Dadra and Nagar Haveli and Daman and Diu', gst: ['26', '25'] },
  { name: 'Delhi', gst: ['07'] },
  { name: 'Goa', gst: ['30'] },
  { name: 'Gujarat', gst: ['24'] },
  { name: 'Haryana', gst: ['06'] },
  { name: 'Himachal Pradesh', gst: ['02'] },
  { name: 'Jammu and Kashmir', gst: ['01'] },
  { name: 'Jharkhand', gst: ['20'] },
  { name: 'Karnataka', gst: ['29'] },
  { name: 'Kerala', gst: ['32'] },
  { name: 'Ladakh', gst: ['38'] },
  { name: 'Lakshadweep', gst: ['31'] },
  { name: 'Madhya Pradesh', gst: ['23'] },
  { name: 'Maharashtra', gst: ['27'] },
  { name: 'Manipur', gst: ['14'] },
  { name: 'Meghalaya', gst: ['17'] },
  { name: 'Mizoram', gst: ['15'] },
  { name: 'Nagaland', gst: ['13'] },
  { name: 'Odisha', gst: ['21'] },
  { name: 'Puducherry', gst: ['34'] },
  { name: 'Punjab', gst: ['03'] },
  { name: 'Rajasthan', gst: ['08'] },
  { name: 'Sikkim', gst: ['11'] },
  { name: 'Tamil Nadu', gst: ['33'] },
  { name: 'Telangana', gst: ['36'] },
  { name: 'Tripura', gst: ['16'] },
  { name: 'Uttar Pradesh', gst: ['09'] },
  { name: 'Uttarakhand', gst: ['05'] },
  { name: 'West Bengal', gst: ['19'] },
];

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

/** Master data tabs, in the order they are set up: carriers, their rates, the lanes they are approved on, then locations and people. */
export const MASTER_TABS: { id: MasterTabId; label: string; add: string }[] = [
  { id: 'carriers', label: 'Carriers', add: 'carrier' },
  { id: 'rate-cards', label: 'Rate cards', add: 'rate card' },
  { id: 'capacity', label: 'Capacity', add: 'commitment' },
  { id: 'lanes', label: 'Lanes', add: 'lane' },
  { id: 'addresses', label: 'Locations', add: 'location' },
  { id: 'users', label: 'Users and roles', add: 'user' },
];

export const CAPACITY_UNIT_LABELS: Record<string, string> = { TRUCKS: 'Trucks', SHIPMENTS: 'Shipments' };
export const CAPACITY_PERIOD_LABELS: Record<string, string> = { DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly' };

export const EMPTY_CAPACITY_FORM: CapacityForm = {
  carrierId: '',
  origin: '',
  destination: '',
  truckType: '',
  bodyType: '',
  unit: 'TRUCKS',
  period: 'WEEKLY',
  minQty: '',
  maxQty: '',
  validFrom: '',
  validTo: '',
  allowExtra: false,
};

export const EMPTY_ADDRESS_FORM: AddressForm = {
  name: '',
  kind: '',
  consigneeName: '',
  gstin: '',
  contactName: '',
  contactPhone: '',
  line1: '',
  city: '',
  state: '',
  pincode: '',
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
  monthlyShipmentLimit: '',
  internalNote: '',
};
export const EMPTY_LANE_FORM: LaneForm = {
  origin: '',
  destination: '',
  truckType: '',
  awardRule: 'ASK',
  distanceKm: '',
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
  addresses: {
    base: '/addresses/bulk',
    noun: 'location',
    plural: 'locations',
    columns: ['name', 'consigneeName', 'city'],
  },
};
