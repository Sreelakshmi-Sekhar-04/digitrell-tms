/** An Indian mobile as typed (+91, 0, spaces, dashes allowed) to the stored form +91XXXXXXXXXX; null when it is not one. */
export function normalisePhone(raw: unknown): string | null {
  const s = String(raw ?? '').replace(/[\s()-]/g, '');
  const digits = s.replace(/^\+?91(?=\d{10}$)/, '').replace(/^0(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}
