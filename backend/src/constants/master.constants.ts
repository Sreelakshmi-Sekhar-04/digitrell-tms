// Shared lists used by the API and (copied) by the web app. Change only with lead review.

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
 * Old truck types still found on existing bookings, lanes, trucks and rate cards. Never offered for new
 * records; an edit may keep one unchanged (see `truckOptions`).
 */
export const LEGACY_TRUCK_TYPES = ['14ft', '17ft', '20ft SXL', '22ft', '24ft'] as const;

/** Truck types a form may submit: the current list, plus any old value the record already holds. */
export const truckOptions = (...keep: (string | null | undefined)[]): readonly string[] => [
  ...TRUCK_TYPES,
  ...LEGACY_TRUCK_TYPES.filter((t) => keep.includes(t)),
];

export const ADDRESS_KINDS = ['PICKUP', 'DROP', 'BOTH'] as const;

export const AWARD_RULES = ['ASK', 'AUTO_LOWEST'] as const;

/**
 * Shipper roles. LOGISTICS_HEAD manages settings and users and approves up to a limit;
 * APPROVER approves up to a limit; ACCOUNTS_PAYABLE approves payments up to a limit;
 * BOOKING_EXECUTIVE books and tracks but cannot approve.
 */
export const SHIPPER_ROLES = ['LOGISTICS_HEAD', 'APPROVER', 'ACCOUNTS_PAYABLE', 'BOOKING_EXECUTIVE'] as const;
export type ShipperRole = (typeof SHIPPER_ROLES)[number];
export const ROLES_WITH_LIMIT: readonly ShipperRole[] = ['LOGISTICS_HEAD', 'APPROVER', 'ACCOUNTS_PAYABLE'];

export const LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'mr'] as const;

/** How packages are counted on a booking (one unit per material line). */
export const PACKAGE_UNITS = [
  'Cartons', 'Boxes', 'Cases', 'Bags', 'Sacks', 'Pallets', 'Drums',
  'Barrels', 'Bundles', 'Pieces', 'Rolls', 'Reels', 'Crates', 'Coils',
] as const;

/** Units a package's length, width and height can be given in. */
export const DIMENSION_UNITS = ['cm', 'm', 'ft'] as const;
