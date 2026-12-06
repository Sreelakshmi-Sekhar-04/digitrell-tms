/**
 * City names are typed by people, so "Cochin" and "Kochi" must match. Both sides of a comparison go
 * through normCity(): trim, collapse spaces, lowercase, then map a known old or alternate name to
 * the current one.
 */
export const CITY_ALIASES: Record<string, string> = {
  cochin: 'kochi',
  bombay: 'mumbai',
  madras: 'chennai',
  bangalore: 'bengaluru',
  calcutta: 'kolkata',
  trivandrum: 'thiruvananthapuram',
  gurgaon: 'gurugram',
};

export function normCity(name: string | null | undefined): string {
  const s = (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return CITY_ALIASES[s] ?? s;
}

export const sameCity = (a: string | null | undefined, b: string | null | undefined) => normCity(a) === normCity(b);
