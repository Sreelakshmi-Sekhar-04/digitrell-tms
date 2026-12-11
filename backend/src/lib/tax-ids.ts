// Indian tax identifiers: GSTIN and PAN format, the GSTIN check digit, and GST state codes.
// Format checks only: whether a number is really registered needs a provider (not wired). Never generate numbers.

/** GST state codes (first two digits of a GSTIN), by state or union territory name. */
export const GST_STATE_CODES: Record<string, string> = {
  'Jammu and Kashmir': '01',
  'Himachal Pradesh': '02',
  Punjab: '03',
  Chandigarh: '04',
  Uttarakhand: '05',
  Haryana: '06',
  Delhi: '07',
  Rajasthan: '08',
  'Uttar Pradesh': '09',
  Bihar: '10',
  Sikkim: '11',
  'Arunachal Pradesh': '12',
  Nagaland: '13',
  Manipur: '14',
  Mizoram: '15',
  Tripura: '16',
  Meghalaya: '17',
  Assam: '18',
  'West Bengal': '19',
  Jharkhand: '20',
  Odisha: '21',
  Chhattisgarh: '22',
  'Madhya Pradesh': '23',
  Gujarat: '24',
  'Dadra and Nagar Haveli and Daman and Diu': '26',
  Maharashtra: '27',
  Karnataka: '29',
  Goa: '30',
  Lakshadweep: '31',
  Kerala: '32',
  'Tamil Nadu': '33',
  Puducherry: '34',
  'Andaman and Nicobar Islands': '35',
  Telangana: '36',
  'Andhra Pradesh': '37',
  Ladakh: '38',
};

/** State name for a GST state code, e.g. '33' → 'Tamil Nadu'. */
export const stateOfCode = (code: string) => Object.keys(GST_STATE_CODES).find((s) => GST_STATE_CODES[s] === code) ?? null;

/** State code for a state name, case-insensitive ('tamil nadu' → '33'). */
export const codeOfState = (state: string | null | undefined) => {
  if (!state) return null;
  const k = Object.keys(GST_STATE_CODES).find((s) => s.toLowerCase() === state.trim().toLowerCase());
  return k ? GST_STATE_CODES[k] : null;
};

export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const CIN_RE = /^[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The GSTIN check digit (15th character) for the first 14 characters (GSTN mod-36 scheme). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

/** Upper-case and strip spaces; null for empty input. */
export const normaliseId = (raw: unknown) => {
  const s = typeof raw === 'string' ? raw.replace(/\s+/g, '').toUpperCase() : '';
  return s || null;
};

/**
 * Checks a GSTIN: format, check digit, known state code and (when given) that it matches the state.
 * Returns an error message, or null when it is fine.
 */
export function gstinProblem(gstin: string, state?: string | null): string | null {
  if (!GSTIN_RE.test(gstin)) return 'Enter the 15-character GSTIN, e.g. 33ABCDE1234F1Z5.';
  if (gstinCheckChar(gstin.slice(0, 14)) !== gstin[14]) return 'This GSTIN has a wrong check digit. Check the number.';
  const code = gstin.slice(0, 2);
  if (!stateOfCode(code)) return `GSTIN state code ${code} is not a valid state code.`;
  const want = codeOfState(state);
  if (state && want && want !== code)
    return `This GSTIN is from ${stateOfCode(code)} (code ${code}), but the state is ${state} (code ${want}).`;
  return null;
}

/** Checks a PAN's format, and that it matches characters 3–12 of the GSTIN when both are given. */
export function panProblem(pan: string, gstin?: string | null): string | null {
  if (!PAN_RE.test(pan)) return 'Enter the 10-character PAN, e.g. ABCDE1234F.';
  if (gstin && GSTIN_RE.test(gstin) && gstin.slice(2, 12) !== pan) return 'The PAN does not match the PAN inside the GSTIN.';
  return null;
}
