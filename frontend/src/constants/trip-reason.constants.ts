/** Reasons the shipper can give on a shipment. Keys match backend/src/constants/trip-reason.constants.ts. */
export const SHIPPER_REASON_OPTIONS = [
  { value: 'MATERIAL_NOT_READY', label: 'Material not ready' },
  { value: 'DOCK_UNLOADING_DELAY', label: 'Dock or unloading delay' },
  { value: 'DELIVERY_WINDOW_CHANGED', label: 'Delivery window changed' },
  { value: 'ADDRESS_CHANGED', label: 'Address changed' },
  { value: 'DOCUMENTS_PENDING', label: 'Documents pending' },
  { value: 'OTHER', label: 'Other' },
] as const;

export const REASON_NOTE_MAX = 280;

/** Shipment statuses where a reason makes sense (a carrier is on the shipment). */
export const REASON_STATUSES = [
  'AWARDED',
  'SOURCING_TRUCK',
  'TRUCK_CONFIRMED',
  'CLEARED',
  'READY_FOR_PICKUP',
  'IN_TRANSIT',
  'DELIVERED',
];
