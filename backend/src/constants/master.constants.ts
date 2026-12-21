// Shared lists used by the API and (copied) by the web app. Change only with lead review.

// Truck types and body types are master data in the database (TruckType, BodyType): see modules/masters/vehicle-type.service.ts.

export const ADDRESS_KINDS = ['PICKUP', 'DROP', 'BOTH'] as const;

/**
 * States and union territories for a location, with the GST state code a GSTIN registered there starts
 * with (used to check that the GSTIN belongs to the location's state). Andhra Pradesh also has the old
 * code 28; Dadra and Nagar Haveli and Daman and Diu share 26 (25 was Daman and Diu before the merger).
 */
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
