// Driver and consignee portals: steps, reasons and the statuses each portal works with. Change only with lead review.
// No new trip status is added: every step maps onto the shared flow (constants/trip.constants.ts).

/** Trips a driver is working on (assigned and not yet finished). */
export const DRIVER_ACTIVE_STATUSES = [
  'TRUCK_CONFIRMED',
  'CLEARED',
  'READY_FOR_PICKUP',
  'IN_TRANSIT',
  'ON_HOLD',
] as const;
/** Finished from the driver's side: delivered and later, or cancelled. */
export const DRIVER_DONE_STATUSES = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED'] as const;

/**
 * Driver steps, in order. ARRIVED_PICKUP, DEPARTED, LOCATION and ARRIVED_DROP are the shared tracking events
 * (REACHED_PICKUP, LOADED, LOCATION, REACHED_DROP); DELIVERED is the shared delivery. ACKNOWLEDGED and the two
 * loading steps are timestamps only (audit events), so the trip status model is unchanged.
 */
export const DRIVER_STEPS = [
  'ACKNOWLEDGE',
  'ARRIVED_PICKUP',
  'LOADING_STARTED',
  'LOADING_COMPLETED',
  'DEPARTED',
  'LOCATION',
  'ARRIVED_DROP',
  'DELIVERED',
] as const;
export type DriverStep = (typeof DRIVER_STEPS)[number];

/** What a driver can report, and the shared exception kind each becomes. */
export const DRIVER_EXCEPTION_REASONS = {
  VEHICLE_BREAKDOWN: { label: 'Vehicle breakdown', kind: 'BREAKDOWN' },
  TRAFFIC_DELAY: { label: 'Traffic delay', kind: 'DELAY' },
  ACCIDENT: { label: 'Accident', kind: 'ACCIDENT' },
  ROAD_BLOCKAGE: { label: 'Road blocked', kind: 'DELAY' },
  PICKUP_NOT_READY: { label: 'Pickup not ready', kind: 'DELAY' },
  DELIVERY_LOCATION_UNAVAILABLE: { label: 'Delivery location unavailable', kind: 'DELAY' },
  VEHICLE_OR_CARGO_ISSUE: { label: 'Vehicle or cargo issue', kind: 'OTHER' },
  OTHER: { label: 'Other problem', kind: 'OTHER' },
} as const;
export type DriverExceptionReason = keyof typeof DRIVER_EXCEPTION_REASONS;

/** Consignee receipt outcomes (DeliveryConfirmation.outcome). */
export const RECEIPT_OUTCOMES = ['ACCEPTED', 'ACCEPTED_WITH_DISCREPANCY', 'REJECTED'] as const;
export type ReceiptOutcome = (typeof RECEIPT_OUTCOMES)[number];

/** A consignee can confirm receipt once the truck is at the drop or the goods are delivered. */
export const RECEIPT_STATUSES = ['IN_TRANSIT', 'DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'] as const;

/** Driver and vehicle details are shown to the consignee only while the goods are on their way or just delivered. */
export const CONSIGNEE_SEES_DRIVER = ['READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD', 'DELIVERED'] as const;

/** Trip files from the portals (FileUpload.ownerType TRIP_FILE, ownerId = trip id). */
export const TRIP_FILE_KINDS = ['DRIVER_ISSUE', 'RECEIPT'] as const;
export type TripFileKind = (typeof TRIP_FILE_KINDS)[number];
