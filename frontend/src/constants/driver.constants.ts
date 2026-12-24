import type { DriverStep, ExpenseStatus, ExpenseType, LeaveStatus, ProblemKind } from '@/types/driver.types';
import type { Tone } from '@/components/ui/Chip';

export const PROBLEM_MAX = 200;
export const POD_MAX_BYTES = 5 * 1024 * 1024;
export const POD_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';
export const POD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export const PROBLEM_KINDS: { value: ProblemKind; label: string }[] = [
  { value: 'DELAY', label: 'Running late' },
  { value: 'BREAKDOWN', label: 'Breakdown' },
  { value: 'ACCIDENT', label: 'Accident' },
  { value: 'OTHER', label: 'Something else' },
];

/** Step labels, in the order the road goes. The API decides which ones are allowed right now. */
export const STEP_LABELS: Record<DriverStep, string> = {
  reachedPickup: 'Reached pickup',
  loaded: 'Loaded',
  reachedDrop: 'Reached drop',
  delivered: 'Delivered',
  problem: 'Report a delay or problem',
  pod: 'Upload POD photo',
};
export const STEP_ORDER: DriverStep[] = ['reachedPickup', 'loaded', 'reachedDrop', 'delivered', 'pod', 'problem'];

/** Notice kinds a driver gets (docs/carrier/driver-app.md) and the short line the chat says. */
export const DRIVER_NOTICE_LINES: Record<string, string> = {
  DRIVER_ASSIGNED: 'You have a new trip.',
  DRIVER_UNASSIGNED: 'A trip was taken off you.',
  TRIP_RESCHEDULED: 'A trip was rescheduled.',
  TRIP_CANCELLED: 'A trip was cancelled.',
  LR_ISSUED: 'The LR is ready.',
  DRIVER_PASSWORD_RESET: 'Your password was reset.',
};
export const DRIVER_NOTICE_KINDS = Object.keys(DRIVER_NOTICE_LINES);

// ---------- Money, expenses, profile and leave ----------

export const EXPENSE_TYPE_OPTIONS: { value: ExpenseType; label: string }[] = [
  { value: 'DIESEL', label: 'Diesel' },
  { value: 'TOLL', label: 'Toll' },
  { value: 'FOOD', label: 'Food' },
  { value: 'LOADING', label: 'Loading / unloading' },
  { value: 'REPAIR', label: 'Repair' },
  { value: 'OTHER', label: 'Other' },
];
export const EXPENSE_TYPE_LABEL = Object.fromEntries(EXPENSE_TYPE_OPTIONS.map((o) => [o.value, o.label])) as Record<ExpenseType, string>;

export const EXPENSE_STATUS_UI: Record<ExpenseStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for approval', tone: 'action' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral' },
};

export const LEAVE_STATUS_UI: Record<LeaveStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Waiting for approval', tone: 'action' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
export const UPI_PATTERN = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/;

/** Bottom navigation of the driver app. */
export const DRIVER_NAV = [
  { href: '/driver', label: 'Trips', match: (p: string) => p === '/driver' || p.startsWith('/driver/trips') },
  { href: '/driver/earnings', label: 'Earnings', match: (p: string) => p.startsWith('/driver/earnings') },
  { href: '/driver/expenses', label: 'Expenses', match: (p: string) => p.startsWith('/driver/expenses') },
  { href: '/driver/leave', label: 'Leave', match: (p: string) => p.startsWith('/driver/leave') },
  { href: '/driver/profile', label: 'Profile', match: (p: string) => p.startsWith('/driver/profile') },
] as const;
