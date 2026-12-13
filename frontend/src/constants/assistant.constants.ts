import type { GuideOption } from '@/types/assistant.types';

export const ASSISTANT_MAX_MESSAGE = 2000;
/** The character counter appears from this length. */
export const ASSISTANT_COUNTER_FROM = 1800;

export const ASSISTANT_ATTACH_MAX_BYTES = 5 * 1024 * 1024;
export const ASSISTANT_ATTACH_MAX_FILES = 5;
export const ASSISTANT_ATTACH_TYPES = ['image/jpeg', 'image/png', 'application/pdf'];
export const ASSISTANT_ATTACH_ACCEPT = 'image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf';

export const CARRIER_ASSISTANT_STARTERS = [
  'What shipments are waiting for me?',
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
    message: 'The assistant is not switched on for your company yet. Please ask your administrator.',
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

export const ASSISTANT_GENERIC_ERROR = 'The assistant could not answer just now. Please try again.';

/** The guided chat's first question and its options (shipper workspace). Labels match the app's own names. */
export const GUIDE_GREETING = 'What would you like to do today?';
export const GUIDE_MENU: GuideOption[] = [
  { label: 'Book a shipment', intent: { kind: 'book' } },
  { label: 'Track a shipment', intent: { kind: 'track' } },
  { label: 'View shipments', intent: { kind: 'shipments' } },
  { label: 'Find a carrier', intent: { kind: 'carriers' } },
  { label: 'Manage bookings', intent: { kind: 'bookings' } },
  { label: 'View exceptions', intent: { kind: 'exceptions' } },
  { label: 'Other', intent: { kind: 'other' } },
];

/** How many records a guided reply lists before pointing to the full page. */
export const GUIDE_LIST_LIMIT = 6;
