import type { Tone } from '@/components/ui/Chip';
import type {
  DriverAccess,
  CarrierUserForm,
  DocState,
  Driver,
  DriverForm,
  FleetTabId,
  LoadsTabId,
  PolicyAgent,
  RateCard,
  RateCardForm,
  Truck,
  TruckForm,
} from '@/types/carrier.types';

export const CARRIER_ROLE_OPTIONS = [
  {
    value: 'OWNER',
    label: 'Owner',
    help: 'Rates, quotes, accepting quote requests, approvals above limits, users and policies.',
  },
  {
    value: 'TRAFFIC_MANAGER',
    label: 'Traffic manager',
    help: 'Trucks, drivers, assigning trucks, breakdowns and truck swaps.',
  },
  { value: 'ACCOUNTS', label: 'Accounts', help: 'Invoices to shippers, settlements and payments.' },
] as const;

export const OWNERSHIP_LABELS: Record<string, string> = { OWN: 'Own', ATTACHED: 'Attached' };

export const LICENCE_CLASS_OPTIONS = [
  { value: 'LGV', label: 'LGV – Light Goods Vehicle' },
  { value: 'MGV', label: 'MGV – Medium Goods Vehicle' },
  { value: 'HGV', label: 'HGV – Heavy Goods Vehicle' },
  { value: 'EHV', label: 'EHV – Extra Heavy Goods Vehicle' },
];

/** Same rule as the server (carrier/execution.service.ts requiredLicenceClass): does this licence cover the truck? */
export const LIGHT_BODIES = ['14ft', '17ft', '19ft'];

export const CLASS_RANK: Record<string, number> = { LGV: 1, MGV: 2, HGV: 3, EHV: 4 };

export const GST_OPTION_LABELS: Record<string, string> = {
  FCM: 'We charge GST on our invoices (forward charge)',
  RCM: 'Shipper pays GST (reverse charge)',
};

export const TRUCK_STATUS_UI: Record<Truck['status'], { label: string; tone: Tone }> = {
  READY: { label: 'Ready', tone: 'success' },
  EXPIRING: { label: 'Expiring', tone: 'action' },
  ON_TRIP: { label: 'On trip', tone: 'progress' },
  BLOCKED: { label: 'Blocked', tone: 'danger' },
  INACTIVE: { label: 'Deactivated', tone: 'neutral' },
};

export const DOC_STATE_UI: Record<DocState, { label: string; tone: Tone }> = {
  VALID: { label: 'Valid', tone: 'success' },
  EXPIRING: { label: 'Expiring soon', tone: 'action' },
  EXPIRED: { label: 'Expired', tone: 'danger' },
  MISSING: { label: 'Missing', tone: 'danger' },
};

export const DRIVER_STATUS_UI: Record<Driver['status'], { label: string; tone: Tone }> = {
  FREE: { label: 'Free', tone: 'success' },
  ON_TRIP: { label: 'On trip', tone: 'progress' },
  BLOCKED: { label: 'Blocked', tone: 'danger' },
  INACTIVE: { label: 'Deactivated', tone: 'neutral' },
};

export const RATE_STATUS_UI: Record<RateCard['status'], { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  UPCOMING: { label: 'Starts later', tone: 'progress' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  INACTIVE: { label: 'Deactivated', tone: 'neutral' },
};

/** Tailwind classes for the red form-level error box on carrier screens. */
export const ERR_BOX =
  'mb-3 rounded-xl border border-[#E9B8B8] bg-tone-danger-bg px-4 py-3 text-sm font-semibold text-[#7A1616]';

export const FLEET_TABS: { id: FleetTabId; label: string; add?: string }[] = [
  { id: 'trucks', label: 'Trucks', add: 'truck' },
  { id: 'drivers', label: 'Drivers', add: 'driver' },
  { id: 'rates', label: 'Own price list', add: 'rate' },
  { id: 'users', label: 'Users and roles', add: 'user' },
  { id: 'profile', label: 'Company profile' },
];

export const LOADS_TABS: { id: LoadsTabId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'action', label: 'Needs action' },
  { id: 'transit', label: 'In transit' },
  { id: 'delivered', label: 'Delivered and billed' },
  { id: 'closed', label: 'Closed' },
];

// From the design (carrier Policies): the four carrier agents and their one-line jobs.
export const POLICY_AGENTS: { id: PolicyAgent; name: string; desc: string }[] = [
  { id: 'quote', name: 'Quote', desc: 'Prices quote requests from your rate card' },
  { id: 'truckAssignment', name: 'Truck assignment', desc: 'Proposes a free truck and driver' },
  { id: 'documents', name: 'Documents', desc: 'Issues LR and e-way bill' },
  { id: 'billing', name: 'Billing', desc: 'Prepares invoices after POD' },
];
export const POLICY_LEVELS = ['Suggest only', 'Ask first', 'Act within limits'];

export const EMPTY_USER_FORM: CarrierUserForm = { name: '', phone: '', email: '', roles: [], language: 'en' };
export const ASSOCIATION_OPTIONS = [
  { value: 'EMPLOYEE', label: 'Employee' },
  { value: 'CONTRACT', label: 'Contract driver' },
  { value: 'OWNER_DRIVER', label: 'Owner-driver' },
  { value: 'HIRED', label: 'Hired for trips' },
];
export const ASSOCIATION_LABEL: Record<string, string> = Object.fromEntries(
  ASSOCIATION_OPTIONS.map((o) => [o.value, o.label]),
);
export const EMPTY_DRIVER_FORM: DriverForm = {
  name: '',
  countryCode: '+91',
  phone: '',
  altPhone: '',
  address: '',
  associationType: '',
  licenceIssuingState: '',
  licenceIssueDate: '',
  usualTruckId: '',
  email: '',
  licenceNumber: '',
  licenceClass: '',
  licenceExpiry: '',
  language: 'en',
  upiId: '',
};
export const EMPTY_RATE_FORM: RateCardForm = {
  shipperId: '',
  origin: '',
  destination: '',
  truckType: '',
  rate: '',
  bandPct: '5',
  tripCost: '',
  validFrom: '',
  validTo: '',
};
export const EMPTY_TRUCK_FORM: TruckForm = {
  number: '',
  truckType: '',
  ownership: '',
  make: '',
  capacityKg: '',
  ownerName: '',
  ownerPhone: '',
  usualDriverId: '',
  rcExpiry: '',
  insuranceExpiry: '',
  permitExpiry: '',
  fitnessExpiry: '',
  pucExpiry: '',
};

/** The truck papers with a date field in the truck drawer. */
export const TRUCK_DOC_FIELDS = [
  { key: 'rcExpiry', label: 'RC valid to' },
  { key: 'insuranceExpiry', label: 'Insurance valid to' },
  { key: 'permitExpiry', label: 'Permit valid to' },
  { key: 'fitnessExpiry', label: 'Fitness valid to' },
  { key: 'pucExpiry', label: 'PUC valid to' },
] as const;

/** Truck papers that can be uploaded as a file. */
export const PAPERS = [
  { key: 'rcExpiry', label: 'RC' },
  { key: 'insuranceExpiry', label: 'Insurance' },
  { key: 'permitExpiry', label: 'Permit' },
  { key: 'fitnessExpiry', label: 'Fitness' },
  { key: 'pucExpiry', label: 'PUC' },
] as const;
export const ALL_PAPERS = 'ALL';

export const DOC_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
export const DOC_FILE_MAX = 5 * 1024 * 1024;

/** Names for the document kinds on a load. */
export const LOAD_DOC_LABELS: Record<string, string> = {
  LR: 'LR',
  EWAY_BILL: 'E-way bill',
  POD: 'POD photo',
  INVOICE: 'Invoice',
};

export const CLAIM_STATUS_LABELS: Record<string, string> = {
  RAISED: 'Needs your answer',
  ACCEPTED: 'You accepted',
  DISPUTED: 'You disputed',
  WITHDRAWN: 'Withdrawn',
};

export const PROBLEM_KIND_OPTIONS = [
  { value: 'BREAKDOWN', label: 'Breakdown' },
  { value: 'ACCIDENT', label: 'Accident' },
  { value: 'DELAY', label: 'Delay' },
  { value: 'OTHER', label: 'Other' },
];

/** The 9 problem categories (mirror backend DRIVER_EXCEPTION_REASONS); a DELAY kind is only a notice, the rest hold the trip. */
export const PROBLEM_REASON_OPTIONS = [
  { value: 'VEHICLE_BREAKDOWN', label: 'Vehicle breakdown', kind: 'BREAKDOWN' },
  { value: 'ACCIDENT', label: 'Accident', kind: 'ACCIDENT' },
  { value: 'TRAFFIC_DELAY', label: 'Traffic delay', kind: 'DELAY' },
  { value: 'ROAD_BLOCKAGE', label: 'Road blockage', kind: 'DELAY' },
  { value: 'PICKUP_DELAY', label: 'Pickup delay', kind: 'DELAY' },
  { value: 'DELIVERY_DELAY', label: 'Delivery delay', kind: 'DELAY' },
  { value: 'VEHICLE_ISSUE', label: 'Vehicle issue', kind: 'OTHER' },
  { value: 'CARGO_ISSUE', label: 'Cargo issue', kind: 'OTHER' },
  { value: 'OTHER', label: 'Other', kind: 'OTHER' },
];
/** Older reason codes still stored on past problems. */
export const LEGACY_PROBLEM_LABELS: Record<string, string> = {
  PICKUP_NOT_READY: 'Pickup delay',
  DELIVERY_LOCATION_UNAVAILABLE: 'Delivery delay',
  VEHICLE_OR_CARGO_ISSUE: 'Vehicle or cargo issue',
};
export const problemLabel = (reason: string | null | undefined) =>
  reason ? (PROBLEM_REASON_OPTIONS.find((o) => o.value === reason)?.label ?? LEGACY_PROBLEM_LABELS[reason] ?? reason) : '';

export const FIX_OPTIONS = [
  { value: 'SWAP', label: 'Swap the truck' },
  { value: 'WAIT', label: 'Wait' },
  { value: 'REPAIR', label: 'Repair on the spot' },
  { value: 'TRANSHIP', label: 'Tranship the goods' },
];

export const PAYER_OPTIONS = [
  { value: 'CARRIER', label: 'We pay' },
  { value: 'SHIPPER', label: 'The shipper pays (needs their approval)' },
];

export const CLAIM_STATUS_TONES: Record<string, Tone> = { RAISED: 'action', ACCEPTED: 'billing', DISPUTED: 'danger' };

export const DRIVER_ACCESS_UI: Record<DriverAccess['status'], { label: string; tone: Tone }> = {
  NONE: { label: 'No app access', tone: 'neutral' },
  INVITED: { label: 'Invited', tone: 'action' },
  ACTIVE: { label: 'App active', tone: 'success' },
  REVOKED: { label: 'Access removed', tone: 'neutral' },
};
