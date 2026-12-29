/** DigitRell staff roles. PLATFORM_ADMIN can change customer accounts; SUPPORT can only look (read-only views). */
export const PLATFORM_ROLES = ['PLATFORM_ADMIN', 'SUPPORT'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];
export const PLATFORM_ADMIN: PlatformRole = 'PLATFORM_ADMIN';
export const SUPPORT: PlatformRole = 'SUPPORT';

/** A staff session ends 8 hours after sign-in, or after 30 minutes without a request. */
export const PLATFORM_SESSION_HOURS = 8;
export const PLATFORM_IDLE_MINUTES = 30;

/** Staff passwords are at least 12 characters (stricter than tenant users). */
export const PLATFORM_MIN_PASSWORD = 12;

/** After 5 wrong passwords in a row the staff account is locked for 15 minutes (stored on the account). */
export const PLATFORM_MAX_FAILURES = 5;
export const PLATFORM_LOCK_MINUTES = 15;

/** Company status set by staff. Offer and sourcing filters only allow ACTIVE and INVITED, so a SUSPENDED carrier is never asked. */
export const COMPANY_SUSPENDED = 'SUSPENDED';
