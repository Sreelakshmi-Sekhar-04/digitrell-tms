// Shared lists used by the API and (copied) by the web app. Change only with lead review.

// Truck types and body types are master data in the database (TruckType, BodyType): see modules/masters/vehicle-type.service.ts.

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
  'Cartons',
  'Boxes',
  'Cases',
  'Bags',
  'Sacks',
  'Pallets',
  'Drums',
  'Barrels',
  'Bundles',
  'Pieces',
  'Rolls',
  'Reels',
  'Crates',
  'Coils',
] as const;

/** Units a package's length, width and height can be given in. */
export const DIMENSION_UNITS = ['cm', 'm', 'ft'] as const;
