import type { Tone } from '@/components/ui/Chip';

/** Chip tone per field-app status label. */
export const FIELD_STATUS_TONE: Record<string, Tone> = {
  Scheduled: 'neutral',
  Assigned: 'neutral',
  'Ready for pickup': 'action',
  'In transit': 'progress',
  'On hold': 'danger',
  Delivered: 'success',
  Completed: 'success',
  Cancelled: 'neutral',
};

/** The consignee app's lists, in the order shown on Home. */
export const CONSIGNEE_BUCKETS: { key: string; label: string }[] = [
  { key: 'PENDING_CONFIRMATION', label: 'Pending confirmation' },
  { key: 'TODAY', label: 'Arriving today' },
  { key: 'IN_TRANSIT', label: 'In transit' },
  { key: 'EXPECTED', label: 'Expected' },
  { key: 'EXCEPTION', label: 'Exceptions' },
  { key: 'DELIVERED', label: 'Delivered' },
];

/** The driver's steps, in order, with the field on the trip that holds each time. */
export const DRIVER_STEP_LIST: { key: string; label: string }[] = [
  { key: 'acknowledgedAt', label: 'Acknowledged' },
  { key: 'reachedPickupAt', label: 'Arrived at pickup' },
  { key: 'loadingStartedAt', label: 'Loading started' },
  { key: 'loadingDoneAt', label: 'Loading completed' },
  { key: 'departedAt', label: 'Departed' },
  { key: 'reachedDropAt', label: 'Arrived at delivery' },
  { key: 'deliveredAt', label: 'Delivered' },
];
