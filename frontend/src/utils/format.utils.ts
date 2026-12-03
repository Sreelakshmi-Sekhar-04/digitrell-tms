/** ₹ with Indian digit grouping, no paise unless present. */
export function rupees(n: number | null | undefined) {
  if (n == null) return '—';
  return '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

/** "+919876543210" → "+91 98765 43210". */
export function prettyPhone(p: string | null | undefined) {
  if (!p) return '—';
  const m = p.match(/^\+91(\d{5})(\d{5})$/);
  return m ? `+91 ${m[1]} ${m[2]}` : p;
}

export const tonnes = (t: number | null) =>
  t == null ? '—' : `${t.toLocaleString('en-IN', { maximumFractionDigits: 2 })} t`;

/** "2027-03-31" → "31 Mar 2027". */
export function prettyDate(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "KR", 482 → "KR-000482". */
export const lrNumber = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;
