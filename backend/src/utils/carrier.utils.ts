import {
  EXPIRY_WARNING_DAYS,
  LICENCE_FORMATS,
  LICENCE_MIN_YEAR,
  INDIAN_STATE_CODES,
} from '../constants/carrier.constants';
import { DAY_MS } from '../constants/time.constants';
import type { DocState } from '../types/carrier.types';

/** Every role a user holds (main role first, no duplicates). */
export function rolesOf(u: { role: string; roles?: string[] | null }): string[] {
  return Array.from(new Set([u.role, ...(u.roles ?? [])]));
}

const STATE_CODES = new Set<string>(INDIAN_STATE_CODES);

export type TruckNumberCheck = { ok: true; number: string } | { ok: false; error: string };

const TRUCK_EXAMPLE = 'e.g. TN 09 BX 4471 or 22 BH 1234 AA';
/** State series: state code, RTO (1–2 digits), series (0–3 letters), number (4 digits). */
const STATE_SERIES = /^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/;
/** Bharat series: year (2 digits), BH, number (4 digits), series (1–2 letters, never I or O). */
const BH_SERIES = /^(\d{2})BH(\d{4})([A-Z]{1,2})$/;

/**
 * Indian registration number as on the RC. Spaces and hyphens are removed and letters capitalised;
 * any other character is refused. Accepts the state series (state code, RTO, series, number), stored
 * with a 2-digit RTO (TN09BX4471, DL01CAB1234), and the Bharat series (22BH1234AA).
 */
export function checkTruckNumber(raw: string, today = new Date()): TruckNumberCheck {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  const fail = (error: string): TruckNumberCheck => ({ ok: false, error });
  if (!s) return fail('Enter the truck number.');
  const bad = Array.from(new Set(s.replace(/[A-Z0-9]/g, '')));
  if (bad.length) return fail(`Use only letters and digits (spaces and hyphens are fine), not ${bad.map((c) => `"${c}"`).join(', ')}.`);

  const bh = s.match(BH_SERIES);
  if (bh) {
    const [, yy, num, series] = bh;
    if (Number(yy) < 21 || Number(yy) > today.getFullYear() % 100)
      return fail(`${yy} is not a Bharat series year. BH numbers start with the year of registration, 21 or later.`);
    if (/[IO]/.test(series)) return fail('Bharat series letters never use I or O. Check the number on the RC.');
    if (!Number(num)) return fail('The 4-digit number cannot be 0000.');
    return { ok: true, number: s };
  }

  const m = s.match(STATE_SERIES);
  if (m) {
    const [, state, rto, series, num] = m;
    if (!STATE_CODES.has(state)) return fail(`${state} is not an Indian state code. Enter the number as on the RC.`);
    if (!Number(rto)) return fail('The RTO code cannot be 0 or 00.');
    if (!Number(num)) return fail('The 4-digit number cannot be 0000.');
    return { ok: true, number: `${state}${rto.padStart(2, '0')}${series}${num}` };
  }
  if (/^[A-Z]{2}/.test(s) && !STATE_CODES.has(s.slice(0, 2)) && !/^\d{2}BH/.test(s))
    return fail(`${s.slice(0, 2)} is not an Indian state code. Enter the number as on the RC.`);
  return fail(`Enter the number as on the RC, ${TRUCK_EXAMPLE}.`);
}

/** Spellings one stored registration may have: trucks saved before the RTO was padded keep "KA1AB1234". */
export function truckNumberVariants(n: string): string[] {
  const m = n.match(/^([A-Z]{2})0(\d)([A-Z]{0,3}\d{4})$/);
  return m ? [n, `${m[1]}${m[2]}${m[3]}`] : [n];
}

export type LicenceCheck = { ok: true; number: string; state: string } | { ok: false; number: string; error: string };

const LICENCE_EXAMPLES = LICENCE_FORMATS.map((f) => f.example).join(', ');

/**
 * Driving licence number: spaces and hyphens removed, letters capitalised, then matched against the
 * supported layouts (LICENCE_FORMATS) with a real state code, a non-zero RTO and serial, and a plausible year.
 */
export function checkLicenceNumber(raw: string, today = new Date()): LicenceCheck {
  const number = raw.replace(/[\s-]/g, '').toUpperCase();
  const fail = (error: string): LicenceCheck => ({ ok: false, number, error });
  if (!number) return fail('Enter the licence number.');
  let error = '';
  for (const f of LICENCE_FORMATS) {
    const g = number.match(f.pattern)?.groups;
    if (!g) continue;
    const state = g.state ?? f.impliedState ?? '';
    if (!STATE_CODES.has(state)) {
      error ||= `${state} is not an Indian state code. A licence number starts with one, e.g. TN or KL.`;
      continue;
    }
    if (f.states && !f.states.includes(state)) continue;
    const year = Number(g.year);
    if (year < LICENCE_MIN_YEAR || year > today.getFullYear()) {
      error ||= `The year in the licence number (${g.year}) is not a valid issue year.`;
      continue;
    }
    if (!Number(g.rto) || !Number(g.serial)) {
      error ||= 'The RTO code and serial in the licence number cannot be all zeros.';
      continue;
    }
    return { ok: true, number, state };
  }
  return fail(error || `Enter the licence number as printed on the licence, e.g. ${LICENCE_EXAMPLES}.`);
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
