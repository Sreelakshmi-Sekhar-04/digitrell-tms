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

export const ISSUE_REASONS = [
  { value: 'VEHICLE_BREAKDOWN', label: 'Vehicle breakdown' },
  { value: 'TRAFFIC_DELAY', label: 'Traffic delay' },
  { value: 'ACCIDENT', label: 'Accident' },
  { value: 'ROAD_BLOCKAGE', label: 'Road blocked' },
  { value: 'PICKUP_NOT_READY', label: 'Pickup not ready' },
  { value: 'DELIVERY_LOCATION_UNAVAILABLE', label: 'Delivery point unavailable' },
  { value: 'VEHICLE_OR_CARGO_ISSUE', label: 'Vehicle or cargo issue' },
  { value: 'OTHER', label: 'Other' },
];

export const ISSUE_STATUS_LABEL: Record<string, string> = {
  OPEN: 'Reported',
  AWAITING_SHIPPER: 'Being handled',
  APPROVED: 'Being handled',
  REJECTED: 'Being handled',
  RESOLVED: 'Resolved',
  NOTICE: 'Noted',
};
