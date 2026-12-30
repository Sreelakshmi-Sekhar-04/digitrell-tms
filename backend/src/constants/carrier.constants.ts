// Carrier roles and defaults (carrier spec §3.1–3.2). Change only with lead review.

/**
 * OWNER (or Key Account Manager): rate contracts, quotes, accepts trips, approves above limits.
 * TRAFFIC_MANAGER: assigns trucks and drivers, keeps fleet and driver records, handles breakdowns.
 * ACCOUNTS: invoices to shippers, settlements, payments.
 * Small carriers give one person several roles; access checks use `role` plus `roles`.
 */
export const CARRIER_ROLES = ['OWNER', 'TRAFFIC_MANAGER', 'ACCOUNTS'] as const;
export type CarrierRole = (typeof CARRIER_ROLES)[number];

/** Agents the carrier controls and their default autonomy: 0 suggest only, 1 ask first, 2 act within limits. */
export const DEFAULT_CARRIER_AUTONOMY = { quote: 1, truckAssignment: 1, documents: 2, billing: 0 } as const;

export const TRUCK_OWNERSHIP = ['OWN', 'ATTACHED'] as const;
/** Goods-vehicle licence classes: Light, Medium, Heavy, Extra Heavy. */
export const LICENCE_CLASSES = ['LGV', 'MGV', 'HGV', 'EHV'] as const;

/** State and UT codes that driving licences and vehicle registrations start with, old and new spellings (OR/OD, UA/UK, CG/CT, TS/TG). */
export const INDIAN_STATE_CODES = [
  'AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'CT', 'DD', 'DL', 'DN', 'GA', 'GJ', 'HP', 'HR', 'JH', 'JK', 'KA',
  'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP', 'MZ', 'NL', 'OD', 'OR', 'PB', 'PY', 'RJ', 'SK', 'TG', 'TN', 'TR',
  'TS', 'UA', 'UK', 'UP', 'WB',
] as const;

/**
 * Licence number layouts accepted, checked after spaces and hyphens are removed and letters are capitalised.
 * Named groups: state (or impliedState when the layout has none), rto, year, serial. `states` limits a
 * layout to those states. To support another state's older layout, add a row here.
 */
export const LICENCE_FORMATS: {
  name: string;
  pattern: RegExp;
  example: string;
  states?: readonly string[];
  impliedState?: string;
}[] = [
  {
    name: 'Current (Sarathi), all states',
    pattern: /^(?<state>[A-Z]{2})(?<rto>\d{2})(?<year>\d{4})(?<serial>\d{7})$/,
    example: 'TN09 2019 0012345',
  },
  {
    name: 'Older, state + RTO / serial / year',
    pattern: /^(?<state>[A-Z]{2})(?<rto>\d{1,3})\/(?<serial>\d{1,7})\/(?<year>\d{4})$/,
    example: 'KL07/12345/2010',
  },
  {
    name: 'Older Kerala, RTO / serial / year',
    pattern: /^(?<rto>\d{1,3})\/(?<serial>\d{1,7})\/(?<year>\d{4})$/,
    example: '5/1234/2005',
    states: ['KL'],
    impliedState: 'KL',
  },
];
/** Earliest issue year a licence number may carry. */
export const LICENCE_MIN_YEAR = 1950;
export const GST_OPTIONS = ['FCM', 'RCM'] as const;

/** Days before a document's expiry when the truck shows "Expiring" (carrier spec C5: alerts at 15 and 1 days). */
export const EXPIRY_WARNING_DAYS = 15;

export const TRUCK_DOCUMENTS = [
  { key: 'rcExpiry', label: 'RC' },
  { key: 'insuranceExpiry', label: 'Insurance' },
  { key: 'permitExpiry', label: 'Permit' },
  { key: 'fitnessExpiry', label: 'Fitness' },
  { key: 'pucExpiry', label: 'PUC' },
] as const;
export type TruckDocKey = (typeof TRUCK_DOCUMENTS)[number]['key'];

// ---------- Driver advances and settlement (carrier only; the shipper never sees any of it) ----------

export const ADVANCE_KINDS = ['ADVANCE', 'REVERSAL'] as const;
export const ADVANCE_STATUSES = ['PENDING_APPROVAL', 'PAID', 'CANCELLED', 'REJECTED'] as const;
export const ADVANCE_PURPOSES = ['DIESEL', 'TOLL', 'FOOD', 'LOADING', 'OTHER'] as const;
/** CARRY_FORWARD is reserved for a balance carried to the driver's next trip. */
export const ADVANCE_MODES = ['UPI', 'CASH', 'CARRY_FORWARD'] as const;
export type AdvancePurpose = (typeof ADVANCE_PURPOSES)[number];
export type AdvanceMode = (typeof ADVANCE_MODES)[number];

/** Approval.kind for an advance above the carrier's limit. */
export const APPROVAL_KIND_DRIVER_ADVANCE = 'DRIVER_ADVANCE';

/** Roles that may give advances / approve, reverse and settle. Approvers are never the maker. */
export const ADVANCE_GIVER_ROLES = ['OWNER', 'TRAFFIC_MANAGER', 'ACCOUNTS'] as const;
export const ADVANCE_APPROVER_ROLES = ['OWNER', 'ACCOUNTS'] as const;

/** Trip statuses in which an advance can be given (a driver is assigned). Settlement stays possible after CLOSED. */
export const ADVANCE_TRIP_STATUSES = [
  'TRUCK_CONFIRMED',
  'CLEARED',
  'READY_FOR_PICKUP',
  'IN_TRANSIT',
  'DELIVERED',
  'POD_RECEIVED',
  'INVOICED',
] as const;

export const SETTLEMENT_STATUSES = ['DRAFT', 'SETTLED'] as const;
export const SETTLEMENT_DIRECTIONS = ['DRIVER_RETURNS', 'CARRIER_PAYS', 'CARRY_FORWARD', 'NIL'] as const;
export const EXPENSE_TYPES = ['DIESEL', 'TOLL', 'FOOD', 'LOADING', 'REPAIR', 'OTHER'] as const;
export type ExpenseType = (typeof EXPENSE_TYPES)[number];

export const DEFAULT_MAX_ADVANCE_PCT = 60;
export const DEFAULT_ADVANCE_APPROVAL_ABOVE = 15000;

/**
 * Audit actions that belong to the carrier alone. They carry the trip id (the carrier's activity shows them),
 * so every shipper read of the audit log must filter these out.
 */
export const CARRIER_PRIVATE_ACTIONS = [
  'DRIVER_ADVANCE_GIVEN',
  'DRIVER_ADVANCE_REQUESTED',
  'DRIVER_ADVANCE_APPROVED',
  'DRIVER_ADVANCE_REJECTED',
  'DRIVER_ADVANCE_CANCELLED',
  'DRIVER_ADVANCE_REVERSED',
  'SETTLEMENT_EXPENSE_ADDED',
  'SETTLEMENT_EXPENSE_DELETED',
  'SETTLEMENT_SAVED',
  'SETTLEMENT_SETTLED',
  'EWB_REQUIREMENT_OVERRIDDEN',
  'EWB_CONSOLIDATED',
  'SETTLEMENT_ALLOWANCE_OVERRIDDEN',
  'DRIVER_ALLOWANCE_SET',
  'DRIVER_EXPENSE_ADDED',
  'DRIVER_EXPENSE_APPROVED',
  'DRIVER_EXPENSE_REJECTED',
  'DRIVER_EXPENSE_WITHDRAWN',
  'DRIVER_LEAVE_REQUESTED',
  'DRIVER_LEAVE_APPROVED',
  'DRIVER_LEAVE_REJECTED',
  'DRIVER_LEAVE_REQUEST_CANCELLED',
  'DRIVER_UPI_CHANGE_REQUESTED_BY_DRIVER',
  'DRIVER_LICENCE_PHOTO_UPLOADED',
  'DRIVER_DECLINED',
] as string[];

// ---------- Driver app money, leave and files ----------

/** A driver-added expense waits for the carrier (PENDING); only APPROVED counts in the settlement. */
export const EXPENSE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];
export const EXPENSE_SOURCES = ['DRIVER', 'CARRIER'] as const;
/** Who may decide a driver's expense, set a trip pay override and settle. Never the driver. */
export const EXPENSE_APPROVER_ROLES = ['OWNER', 'ACCOUNTS'] as const;
/** Who may add an expense on the driver's behalf (approved at once). */
export const EXPENSE_ADDER_ROLES = ['OWNER', 'ACCOUNTS', 'TRAFFIC_MANAGER'] as const;

export const LEAVE_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export const LEAVE_APPROVED = 'APPROVED';
export const LEAVE_APPROVER_ROLES = ['OWNER', 'TRAFFIC_MANAGER'] as const;
/** Furthest ahead (days) a driver may ask for leave, and the longest single request. */
export const LEAVE_MAX_DAYS_AHEAD = 180;
export const LEAVE_MAX_LENGTH_DAYS = 31;

/** FileUpload.ownerType values for the driver app. DRIVER_EXPENSE: ownerId = expense id (docKey receipt). DRIVER: ownerId = driver id (docKey licence). */
export const FILE_OWNER_DRIVER_EXPENSE = 'DRIVER_EXPENSE';
export const FILE_OWNER_DRIVER = 'DRIVER';

/** Licence expiry warning: amber under this many days (the driver app), red once expired. */
export const LICENCE_WARNING_DAYS = 30;

/**
 * DRIVER is a carrier-company login linked to one Driver record (User.driverId). It is deliberately not in
 * CARRIER_ROLES: it cannot be given from the users screen, only by "Invite driver to the app". A driver reaches
 * /api/driver only; every /api/carrier route refuses it (requireCarrier).
 */
export const DRIVER_ROLE = 'DRIVER';
