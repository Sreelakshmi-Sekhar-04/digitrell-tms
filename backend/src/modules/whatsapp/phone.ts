/** Digits only; 10 digits get the 91 prefix; 12 digits starting 91 are kept; anything else is not a number we match. */
export function normalisePhone(raw: string): string | null {
  const d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 10) return `91${d}`;
  if (d.length === 12 && d.startsWith('91')) return d;
  return null;
}
