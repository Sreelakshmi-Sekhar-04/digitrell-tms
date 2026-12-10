/** Trips a driver still works on (assigned until the POD is in), and finished ones (Trip history). */
export const DRIVER_ACTIVE = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD', 'DELIVERED'] as const;
export const DRIVER_HISTORY = ['POD_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED'] as const;

/**
 * Steps the driver records. Each maps onto the existing event model; no new trip status is added:
 * REACHED_PICKUP, DEPARTED (= LOADED, moves the trip to In transit), LOCATION and REACHED_DROP are the existing
 * tracking events; LOADING_STARTED and LOADING_DONE are audit events only (TRACK_LOADING_*).
 */
export const DRIVER_STEPS = ['REACHED_PICKUP', 'LOADING_STARTED', 'LOADING_DONE', 'DEPARTED', 'LOCATION', 'REACHED_DROP'] as const;
export type DriverStep = (typeof DRIVER_STEPS)[number];

/** Audit actions read back to know which steps are done. */
export const STEP_ACTIONS = {
  acknowledged: 'DRIVER_ACKNOWLEDGED',
  reachedPickup: 'TRACK_REACHED_PICKUP',
  loadingStarted: 'TRACK_LOADING_STARTED',
  loadingDone: 'TRACK_LOADING_DONE',
  departed: 'TRACK_LOADED',
  reachedDrop: 'TRACK_REACHED_DROP',
  delivered: 'DELIVERED',
} as const;

/** Status words for the field apps (no internal sourcing states are shown there). */
export const FIELD_STATUS_LABEL: Record<string, string> = {
  TRUCK_CONFIRMED: 'Assigned',
  CLEARED: 'Assigned',
  READY_FOR_PICKUP: 'Ready for pickup',
  IN_TRANSIT: 'In transit',
  ON_HOLD: 'On hold',
  DELIVERED: 'Delivered',
  POD_RECEIVED: 'Completed',
  INVOICED: 'Completed',
  CLOSED: 'Completed',
  CANCELLED: 'Cancelled',
};
