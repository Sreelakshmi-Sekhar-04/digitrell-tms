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
