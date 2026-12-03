export const SESSION_HOURS = 12;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/*
 * Sign-in throttling: after MAX_FAILURES wrong attempts for one email within LOCK_MINUTES, further
 * attempts are refused until the window passes. In memory, per API instance; with several
 * instances, move this to a shared store (e.g. Redis) — noted in the final report.
 */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;
