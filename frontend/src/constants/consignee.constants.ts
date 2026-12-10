import type { ConsigneeForm } from '@/types/consignee.types';

export const EMPTY_CONSIGNEE_FORM: ConsigneeForm = {
  name: '',
  contactName: '',
  email: '',
  mobile: '',
  altPhone: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  country: 'India',
  postalCode: '',
  deliveryNotes: '',
};

export const LOGIN_STATE_LABEL: Record<string, string> = {
  ACTIVE: 'Login active',
  INVITED: 'Invite sent',
  REVOKED: 'Login revoked',
};

/** What a driver can report from the driver app. */
export const FIELD_REPORT_KINDS: { value: string; label: string }[] = [
  { value: 'BREAKDOWN', label: 'Breakdown' },
  { value: 'DELAY', label: 'Delay' },
  { value: 'ACCIDENT', label: 'Accident' },
  { value: 'PICKUP_NOT_READY', label: 'Pickup not ready' },
  { value: 'DELIVERY_LOCATION_UNAVAILABLE', label: 'Delivery location unavailable' },
  { value: 'CARGO_ISSUE', label: 'Cargo issue' },
  { value: 'OTHER', label: 'Other' },
];
