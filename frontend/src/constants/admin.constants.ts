import type { AdminNavItem, PlatformRole } from '@/types/admin.types';

/** Staff passwords are at least 12 characters (the server checks too). */
export const ADMIN_MIN_PASSWORD = 12;

export const ADMIN_ROLE_LABELS: Record<PlatformRole, string> = {
  PLATFORM_ADMIN: 'Platform admin',
  SUPPORT: 'Support (read-only)',
};

export const ADMIN_NAV: AdminNavItem[] = [
  { label: 'Accounts', href: '/admin/accounts', stage: 2, blurb: 'Set up shipper and carrier companies and their first admin, suspend or reactivate them, and set their LR and invoice number series.' },
  { label: 'People', href: '/admin/people', stage: 3, blurb: 'Find a user across companies to resend an invite, unlock, deactivate, or send a set-password link to their own email.' },
  { label: 'Audit', href: '/admin/audit', stage: 4, blurb: 'Every staff action and support view, with who did it and why.' },
  { label: 'Masters', href: '/admin/masters', stage: 4, blurb: 'Central truck types and body types used by every company.' },
  { label: 'Staff', href: '/admin/staff', stage: 4, adminOnly: true, blurb: 'Invite DigitRell staff, change their role, or switch off their access.' },
  { label: 'Health', href: '/admin/health', stage: 4, blurb: 'Platform health: database, migrations, counts and sign-in failures.' },
];

export const COMPANY_TYPE_LABELS = { SHIPPER: 'Shipper', CARRIER: 'Carrier' } as const;
export const COMPANY_STATE_UI = {
  ONBOARDING: { label: 'Onboarding', tone: 'action' },
  LIVE: { label: 'Live', tone: 'success' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
} as const;
export const COMPANY_STATUS_UI = {
  INVITED: { label: 'Invited', tone: 'neutral' },
  ACTIVE: { label: 'Active', tone: 'success' },
  SUSPENDED: { label: 'Suspended', tone: 'danger' },
} as const;
export const USER_STATUS_UI = {
  ACTIVE: { label: 'Active', tone: 'success' },
  INVITED: { label: 'Invited', tone: 'neutral' },
  INACTIVE: { label: 'Switched off', tone: 'danger' },
} as const;
export const WAITING_APPROVAL_UI = { label: 'Waiting for approval', tone: 'action' } as const;
export const FIRST_ADMIN_ROLE_LABELS = { SHIPPER: 'Logistics head', CARRIER: 'Owner' } as const;
export const ROLE_LABELS: Record<string, string> = {
  LOGISTICS_HEAD: 'Logistics head',
  APPROVER: 'Approver',
  ACCOUNTS_PAYABLE: 'Accounts payable',
  BOOKING_EXECUTIVE: 'Booking executive',
  OWNER: 'Owner',
  TRAFFIC_MANAGER: 'Traffic manager',
  ACCOUNTS: 'Accounts',
};
export const STATE_FILTERS = [
  { value: '', label: 'All states' },
  { value: 'WAITING_APPROVAL', label: 'Waiting for approval' },
  { value: 'ONBOARDING', label: 'Onboarding' },
  { value: 'LIVE', label: 'Live' },
  { value: 'INVITED', label: 'Invited (nobody joined)' },
  { value: 'SUSPENDED', label: 'Suspended' },
] as const;
