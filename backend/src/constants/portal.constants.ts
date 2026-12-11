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

/**
 * Problem categories a driver (or the carrier desk) can report, and the shared exception kind each becomes.
 * DELAY kinds are notices (no hold); the others put the trip on hold as before.
 */
export const DRIVER_EXCEPTION_REASONS = {
  VEHICLE_BREAKDOWN: { label: 'Vehicle breakdown', kind: 'BREAKDOWN' },
  ACCIDENT: { label: 'Accident', kind: 'ACCIDENT' },
  TRAFFIC_DELAY: { label: 'Traffic delay', kind: 'DELAY' },
  ROAD_BLOCKAGE: { label: 'Road blockage', kind: 'DELAY' },
  PICKUP_DELAY: { label: 'Pickup delay', kind: 'DELAY' },
  DELIVERY_DELAY: { label: 'Delivery delay', kind: 'DELAY' },
  VEHICLE_ISSUE: { label: 'Vehicle issue', kind: 'OTHER' },
  CARGO_ISSUE: { label: 'Cargo issue', kind: 'OTHER' },
  OTHER: { label: 'Other', kind: 'OTHER' },
} as const;
/** Older reason codes still stored on past exceptions; shown with these labels, no longer offered. */
export const LEGACY_EXCEPTION_REASONS: Record<string, string> = {
  PICKUP_NOT_READY: 'Pickup delay',
  DELIVERY_LOCATION_UNAVAILABLE: 'Delivery delay',
  VEHICLE_OR_CARGO_ISSUE: 'Vehicle or cargo issue',
};
export type DriverExceptionReason = keyof typeof DRIVER_EXCEPTION_REASONS;

/**
 * Consignee receipt outcomes (DeliveryConfirmation.outcome): full quantity, part of it (short, nothing damaged),
 * received with a discrepancy (damaged or wrong goods, with or without shortage), or rejected with a reason.
 */
export const RECEIPT_OUTCOMES = ['ACCEPTED', 'PARTIAL', 'ACCEPTED_WITH_DISCREPANCY', 'REJECTED'] as const;
export type ReceiptOutcome = (typeof RECEIPT_OUTCOMES)[number];

/** A consignee can confirm receipt once the truck is at the drop or the goods are delivered. */
export const RECEIPT_STATUSES = ['IN_TRANSIT', 'DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'] as const;

/** Driver and vehicle details are shown to the consignee only while the goods are on their way or just delivered. */
export const CONSIGNEE_SEES_DRIVER = ['READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD', 'DELIVERED'] as const;

/** Trip files from the portals (FileUpload.ownerType TRIP_FILE, ownerId = trip id). EVENT = a milestone photo, docKey `EVENT:<type>`. */
export const TRIP_FILE_KINDS = ['DRIVER_ISSUE', 'RECEIPT', 'EVENT'] as const;
export type TripFileKind = (typeof TRIP_FILE_KINDS)[number];
