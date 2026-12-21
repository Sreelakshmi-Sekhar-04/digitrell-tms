import type { GuideOption } from '@/types/assistant.types';

export const ASSISTANT_MAX_MESSAGE = 2000;
/** The character counter appears from this length. */
export const ASSISTANT_COUNTER_FROM = 1800;

export const ASSISTANT_ATTACH_MAX_BYTES = 5 * 1024 * 1024;
export const ASSISTANT_ATTACH_MAX_FILES = 5;
export const ASSISTANT_ATTACH_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
export const ASSISTANT_ATTACH_ACCEPT = 'image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf';

export const CARRIER_ASSISTANT_STARTERS = [
  'Which shipments are available for me?',
  'Which trips are on the road?',
  'Assign a truck',
  'Mark a shipment delivered',
  'Upload a POD',
];

/** Typed-question starters the AI answers (shown under Other in the guided menu). */
export const ASSISTANT_STARTERS = [
  'Book a shipment',
  "What's waiting for my approval?",
  'Award the best quote',
  'Show shipments on the road',
  'Where is my latest shipment?',
  'Which invoices are due this week?',
];

export const ASSISTANT_ERROR_TEXT: Record<string, { message: string; retryable: boolean }> = {
  ASSISTANT_NOT_CONFIGURED: {
    message: "I can't answer typed questions yet: the AI for this assistant isn't set up on this server. An administrator can switch it on. You can still pick what you want to do below.",
    retryable: false,
  },
  ASSISTANT_RATE_LIMITED: {
    message: "You're asking a little too fast. Wait a few seconds and send it again.",
    retryable: true,
  },
  ASSISTANT_DAILY_QUOTA: {
    message: "You've reached today's assistant limit. It resets tomorrow.",
    retryable: false,
  },
  NETWORK: { message: "Can't reach the server. Check your connection and try again.", retryable: true },
};

export const ASSISTANT_GENERIC_ERROR = 'Sorry, I could not answer just now. Please try again in a moment.';

/** The guided chat's first question and its options (shipper workspace). Labels match the app's own names. */
export const GUIDE_MENU: GuideOption[] = [
  { label: 'Book a shipment', intent: { kind: 'book' } },
  { label: 'Track a shipment', intent: { kind: 'track' } },
  { label: 'View shipments', intent: { kind: 'shipments' } },
  { label: 'Find a carrier', intent: { kind: 'carriers' } },
  { label: 'Manage bookings', intent: { kind: 'bookings' } },
  { label: 'View exceptions', intent: { kind: 'exceptions' } },
  { label: 'Ask something else', intent: { kind: 'other' } },
];

/** How many records a guided reply lists before pointing to the full page. */
export const GUIDE_LIST_LIMIT = 6;

/** Carrier roles that may do each kind of work, exactly as the carrier screens and API (load.routes.ts). */
export const CARRIER_CAN = {
  answer: ['OWNER', 'TRAFFIC_MANAGER'],
  assign: ['OWNER', 'TRAFFIC_MANAGER'],
  run: ['OWNER', 'TRAFFIC_MANAGER'],
  bill: ['OWNER', 'ACCOUNTS'],
  approve: ['OWNER', 'ACCOUNTS'],
  owner: ['OWNER'],
} as const;

/**
 * The carrier's guided menu. `roles` lists who sees the option (absent: every carrier role); the API checks the
 * same roles again on every request, so hiding an option is only a convenience. Labels use the app's own names.
 */
export const CARRIER_GUIDE_MENU: (GuideOption & { roles?: readonly string[] })[] = [
  { label: 'Available shipments', intent: { kind: 'cLoads', view: 'offers', label: 'Available shipments' } },
  { label: 'Manage trips', intent: { kind: 'cLoads', view: 'status', label: 'Ready for pickup and in transit' }, roles: CARRIER_CAN.run },
  { label: 'Assign truck and driver', intent: { kind: 'cLoads', view: 'assign', label: 'Waiting for a truck' }, roles: CARRIER_CAN.assign },
  { label: 'View shipments', intent: { kind: 'cShipments' } },
  { label: 'Issue LR', intent: { kind: 'cLoads', view: 'lr', label: 'Waiting for the LR' }, roles: CARRIER_CAN.assign },
  { label: 'Submit POD', intent: { kind: 'cLoads', view: 'pod', label: 'Waiting for the POD' }, roles: CARRIER_CAN.run },
  { label: 'Problems and exceptions', intent: { kind: 'cLoads', view: 'hold', label: 'Shipments on hold' } },
  { label: 'Billing and payments', intent: { kind: 'cBilling' }, roles: CARRIER_CAN.bill },
  { label: 'Approvals', intent: { kind: 'cApprovals' }, roles: CARRIER_CAN.approve },
  { label: 'Fleet availability', intent: { kind: 'cFleet' } },
  { label: 'Performance', intent: { kind: 'cPerformance' } },
  { label: 'Ask something else', intent: { kind: 'other' } },
];
