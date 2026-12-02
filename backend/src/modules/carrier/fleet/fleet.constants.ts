/** Trip statuses during which a truck and driver are busy. */
export const BUSY = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD'] as const;
export const UPI_RE = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

/** Truck paper uploads (photo or PDF of RC, insurance, permit, fitness, PUC). */
export const MAX_FILE = 5 * 1024 * 1024;
export const FILE_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

/** Sort order of the truck list by status. */
export const TRUCK_STATUS_ORDER = { BLOCKED: 0, EXPIRING: 1, READY: 2, ON_TRIP: 3, INACTIVE: 4 } as const;
