import type { Tone } from '@/components/ui/Chip';

/** What the big button says, per `nextStep`. */
export const DRIVER_STEP_UI: Record<string, { title: string; button?: string; note?: string }> = {
  ACKNOWLEDGE: { title: 'Acknowledge this trip', button: 'Acknowledge trip', note: 'Confirm you have seen this trip.' },
  ARRIVED_PICKUP: { title: 'Next: reach the pickup', button: "I've arrived at pickup" },
  LOADING_STARTED: { title: 'Next: start loading', button: 'Loading started' },
  LOADING_COMPLETED: { title: 'Next: finish loading', button: 'Loading completed' },
  DEPARTED: { title: 'Next: leave for delivery', button: 'Start trip' },
  ARRIVED_DROP: { title: 'Next: reach the delivery point', button: "I've arrived at delivery" },
  DELIVERED: { title: 'Next: confirm delivery', button: 'Confirm delivery' },
  POD: { title: 'Upload proof of delivery', note: 'Take a clear photo of the signed delivery copy.' },
  WAIT_LR: { title: 'Waiting for the LR', note: 'Waiting for the LR from your office. You will be notified.' },
  WAIT_HOLD: { title: 'Trip on hold', note: 'On hold: your office is handling the problem.' },
  DONE: { title: 'All done', note: 'Nothing more to do on this trip.' },
};

export const STEP_TONE: Record<string, Tone> = {
  ON_HOLD: 'danger',
  IN_TRANSIT: 'progress',
  READY_FOR_PICKUP: 'action',
  DELIVERED: 'success',
  POD_RECEIVED: 'success',
  INVOICED: 'success',
  CLOSED: 'success',
  CANCELLED: 'neutral',
};

/** The 9 problem categories (mirror backend DRIVER_EXCEPTION_REASONS). */
export const ISSUE_REASONS = [
  { value: 'VEHICLE_BREAKDOWN', label: 'Vehicle breakdown' },
  { value: 'ACCIDENT', label: 'Accident' },
  { value: 'TRAFFIC_DELAY', label: 'Traffic delay' },
  { value: 'ROAD_BLOCKAGE', label: 'Road blockage' },
  { value: 'PICKUP_DELAY', label: 'Pickup delay' },
  { value: 'DELIVERY_DELAY', label: 'Delivery delay' },
  { value: 'VEHICLE_ISSUE', label: 'Vehicle issue' },
  { value: 'CARGO_ISSUE', label: 'Cargo issue' },
  { value: 'OTHER', label: 'Other' },
];
/** Older reason codes on past problems: shown with these labels, no longer offered. */
export const LEGACY_ISSUE_LABELS: Record<string, string> = {
  PICKUP_NOT_READY: 'Pickup delay',
  DELIVERY_LOCATION_UNAVAILABLE: 'Delivery delay',
  VEHICLE_OR_CARGO_ISSUE: 'Vehicle or cargo issue',
};

export const ISSUE_STATUS_LABEL: Record<string, string> = {
  OPEN: 'Reported',
  AWAITING_SHIPPER: 'Being handled',
  APPROVED: 'Being handled',
  REJECTED: 'Being handled',
  RESOLVED: 'Resolved',
  NOTICE: 'Noted',
};

export const POD_STATUS_LABEL: Record<string, string> = {
  SUBMITTED: 'Submitted',
  PENDING_VERIFICATION: 'Pending verification',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export const EXPENSE_CATEGORY_OPTIONS = [
  { value: 'DIESEL', label: 'Diesel' },
  { value: 'TOLL', label: 'Toll' },
  { value: 'LOADING', label: 'Loading' },
  { value: 'UNLOADING', label: 'Unloading' },
  { value: 'PARKING', label: 'Parking' },
  { value: 'FOOD', label: 'Food' },
  { value: 'REPAIR', label: 'Repair' },
  { value: 'OTHER', label: 'Other' },
];
export const EXPENSE_STATUS_UI: Record<string, { label: string; tone: Tone }> = {
  SUBMITTED: { label: 'Waiting for approval', tone: 'action' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};
