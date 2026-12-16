/** Why a shipment is late or changed. Each side picks from its own list; OTHER needs a note. */
export const REASON_SIDES = ['SHIPPER', 'CARRIER'] as const;
export type ReasonSide = (typeof REASON_SIDES)[number];

export const CARRIER_REASONS = {
  BREAKDOWN: 'Breakdown',
  TRAFFIC: 'Traffic',
  WEATHER: 'Weather',
  PICKUP_LOADING_DELAY: 'Delay at pickup / loading',
  DROP_UNLOADING_DELAY: 'Delay at drop / unloading',
  CHECKPOST_DOCUMENTS: 'Checkpost or documents',
  DRIVER_ISSUE: 'Driver issue',
  ACCIDENT: 'Accident',
  OTHER: 'Other',
} as const;

export const SHIPPER_REASONS = {
  MATERIAL_NOT_READY: 'Material not ready',
  DOCK_UNLOADING_DELAY: 'Dock or unloading delay',
  DELIVERY_WINDOW_CHANGED: 'Delivery window changed',
  ADDRESS_CHANGED: 'Address changed',
  DOCUMENTS_PENDING: 'Documents pending',
  OTHER: 'Other',
} as const;

export const REASON_LABELS: Record<ReasonSide, Record<string, string>> = {
  CARRIER: CARRIER_REASONS,
  SHIPPER: SHIPPER_REASONS,
};

export const REASON_NOTE_MAX = 280;
/** A carrier ETA that moves this far past the previous one needs a reason. */
export const REASON_ETA_SLIP_MS = 30 * 60 * 1000;
