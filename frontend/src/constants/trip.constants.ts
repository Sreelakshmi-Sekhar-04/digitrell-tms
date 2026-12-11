import type { Tone } from '@/components/ui/Chip';
import type { QuoteRow, TripTab } from '@/types/trip.types';

export const CANCEL_REASONS = [
  { value: 'ORDER_CANCELLED', label: 'Order cancelled by the customer' },
  { value: 'WRONG_DETAILS', label: 'Wrong details, will rebook' },
  { value: 'OTHER_MODE', label: 'Moved to another mode or vendor' },
  { value: 'NO_SUITABLE_QUOTE', label: 'No suitable quote' },
  { value: 'OTHER', label: 'Other (write below)' },
];

export const POD_RULE_LABEL: Record<string, string> = {
  DIGITAL: 'Digital photo accepted',
  HARD_COPY: 'Hard copy required before billing',
  BOTH: 'Photo to bill, hard copy before payment',
};

/** the 7 stages on the shipment progress bar; each BRD status maps to one. */
export const STAGES = [
  'Booked',
  'Offer',
  'Awarded',
  'Truck and documents',
  'In transit',
  'Delivered and POD',
  'Billed and paid',
];

export const STAGE_OF: Record<string, number> = {
  REQUEST_RECEIVED: 0,
  BOOKED: 0,
  QUOTES_REQUESTED: 1,
  QUOTES_RECEIVED: 1,
  AWARDED: 2,
  SOURCING_TRUCK: 2,
  TRUCK_CONFIRMED: 3,
  CLEARED: 3,
  READY_FOR_PICKUP: 3,
  IN_TRANSIT: 4,
  ON_HOLD: 4,
  DELIVERED: 5,
  POD_RECEIVED: 5,
  INVOICED: 6,
  CLOSED: 7,
};

/** The fileUrl marker for a POD photo the carrier uploaded to our own storage. */
export const STORED_POD_PHOTO = 'stored:pod-photo';

export const CLAIM_TONE: Record<string, Tone> = {
  AWAITING_HEAD: 'billing',
  HEAD_REJECTED: 'danger',
  RAISED: 'action',
  ACCEPTED: 'success',
  DISPUTED: 'danger',
  WITHDRAWN: 'neutral',
};

export const CLAIM_LABEL: Record<string, string> = {
  AWAITING_HEAD: 'Waiting for Head – Logistics',
  HEAD_REJECTED: 'Not approved by Head – Logistics',
  RAISED: 'Waiting for carrier',
  ACCEPTED: 'Accepted by carrier',
  DISPUTED: 'Disputed',
  WITHDRAWN: 'Withdrawn',
};

/** Chip tone for each step of the offer list. */
export const QUOTE_CHIP: Record<QuoteRow['status'], { tone: Tone }> = {
  QUEUED: { tone: 'neutral' },
  REQUESTED: { tone: 'progress' },
  ACCEPTED: { tone: 'action' },
  AWARDED: { tone: 'success' },
  DECLINED: { tone: 'neutral' },
  EXPIRED: { tone: 'neutral' },
  REJECTED_BY_SHIPPER: { tone: 'danger' },
  WITHDRAWN: { tone: 'neutral' },
  QUOTED: { tone: 'neutral' },
  LOST: { tone: 'neutral' },
};

export const TRIP_TABS: { id: TripTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'action', label: 'Needs action' },
  { id: 'transit', label: 'In transit' },
  { id: 'delivered', label: 'Delivered and billed' },
  { id: 'closed', label: 'Closed' },
];

/** Shipment statuses after which the consignee can no longer be changed (the API refuses with WRONG_STATE). */
export const CONSIGNEE_LOCKED_STATUSES = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED'];

export const CONSIGNEE_ACTION_LABELS: Record<string, string> = {
  CONSIGNEE_ASSIGNED: 'Set',
  CONSIGNEE_CHANGED: 'Changed',
  CONSIGNEE_REMOVED: 'Removed',
};
