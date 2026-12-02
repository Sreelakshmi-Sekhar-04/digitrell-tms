import { EXPIRY_WARNING_DAYS } from '../constants/carrier.constants';
import { DAY_MS } from '../constants/time.constants';
import type { DocState } from '../types/carrier.types';

/** Every role a user holds (main role first, no duplicates). */
export function rolesOf(u: { role: string; roles?: string[] | null }): string[] {
  return Array.from(new Set([u.role, ...(u.roles ?? [])]));
}

/**
 * Indian registration number, normalised to capitals without spaces: TN09BX4471, or the
 * Bharat series 22BH1234AA. Returns null if it doesn't look like one.
 */
export function normaliseTruckNumber(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[\s.-]/g, '');
  if (/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(s)) return s;
  if (/^\d{2}BH\d{4}[A-Z]{1,2}$/.test(s)) return s;
  return null;
}

/** "TN09BX4471" → "TN 09 BX 4471"; "22BH1234AA" → "22 BH 1234 AA". */
export function formatTruckNumber(n: string): string {
  const bh = n.match(/^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/);
  if (bh) return bh.slice(1).join(' ');
  const m = n.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/);
  if (!m) return n;
  return [m[1], m[2].padStart(2, '0'), m[3], m[4]].filter(Boolean).join(' ');
}

/** One document's state on a given DAY_MS. Missing dates count as not checked, which blocks assignment. */
export function docState(expiry: Date | null | undefined, today = new Date()): DocState {
  if (!expiry) return 'MISSING';
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (expiry.getTime() < start) return 'EXPIRED';
  if (expiry.getTime() < start + EXPIRY_WARNING_DAYS * DAY_MS) return 'EXPIRING';
  return 'VALID';
}
