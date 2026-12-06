// Mirrors backend/src/constants/master.constants.ts. Keep the two in step.
import type { AddressForm, CarrierForm, LaneForm, MasterBulkConfig, MasterTabId, UserForm } from '@/types/master.types';

export const TRUCK_TYPES = [
  '19ft',
  '22ft container',
  '32ft SXL',
  '32ft MXL',
  '12-wheel open',
  '40ft trailer',
  '20ft ISO container',
  '40ft ISO container',
] as const;

/** Label shown for each stored truck type. */
export const TRUCK_TYPE_LABELS: Record<string, string> = {
  '19ft': '19 ft (Eicher), 7 t',
  '22ft container': '22 ft container, 10 t',
  '32ft SXL': '32 ft SXL, 7–9 t',
  '32ft MXL': '32 ft MXL, 15–18 t',
  '12-wheel open': '12-wheel open, 25 t',
  '40ft trailer': '40 ft trailer, 25–32 t',
  '20ft ISO container': '20 ft ISO container (EXIM)',
  '40ft ISO container': '40 ft ISO container (EXIM)',
};

/** The label for a stored truck type; an unknown (old) value is shown as it is. */
export const truckLabel = (v: string | null | undefined): string => (v ? (TRUCK_TYPE_LABELS[v] ?? v) : '');

/**
 * Dropdown options for a truck type: the current list, plus the record's own value when it is an old
 * type (shown as "<value> (old type)") so editing does not blank it.
 */
export function truckSelectOptions(current?: string | null): { value: string; label: string }[] {
  const opts = TRUCK_TYPES.map((t) => ({ value: t as string, label: truckLabel(t) }));
  if (current && !(TRUCK_TYPES as readonly string[]).includes(current))
    opts.push({ value: current, label: `${current} (old type)` });
  return opts;
}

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
