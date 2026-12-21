import type { DriverStep, DriverTrip } from '@/types/driver.types';
import { STEP_ORDER } from '@/constants/driver.constants';

/** A Google Maps search link built from the address the shipper gave. */
export function mapLink(place: { address?: string | null; city?: string | null; name?: string | null }) {
  const q = [place.address, place.city].filter(Boolean).join(', ') || place.name || '';
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : null;
}

/** Keeps digits and a leading + so the phone app can dial it. */
export const telHref = (phone: string | null | undefined) => (phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : null);

/** The steps the API allows now, in order. Nothing is guessed on the screen. */
export const allowedSteps = (t: DriverTrip): DriverStep[] => STEP_ORDER.filter((s) => t.allowed[s]);

/** "1,250 kg" or "9.5 t". */
export function weightText(kg: number | null) {
  if (kg == null) return '';
  return kg >= 1000 ? `${Number((kg / 1000).toFixed(2))} t` : `${kg} kg`;
}

export const tripHref = (id: string) => `/driver/trips/${id}`;

/** "2026-12" → "December 2026". */
export const monthLabel = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The month before or after "2026-12". */
export function shiftMonth(m: string, by: number) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** What a balance means to the driver: negative = the carrier pays you, positive = you return money. */
export function balanceText(balance: number, fmt: (n: number) => string) {
  if (balance < 0) return `You get ${fmt(-balance)}`;
  if (balance > 0) return `You return ${fmt(balance)}`;
  return 'Nothing due';
}

/** Licence warning shown on the profile: amber under 30 days, red once expired. */
export function licenceNote(state: string, daysLeft: number | null) {
  if (state === 'EXPIRED') return { tone: 'danger' as const, text: `Your licence expired ${daysLeft != null ? `${-daysLeft} day(s) ago` : ''}. Renew it, and tell your transporter.` };
  if (state === 'EXPIRING') return { tone: 'action' as const, text: `Your licence expires in ${daysLeft} day(s). Renew it soon.` };
  if (state === 'MISSING') return { tone: 'action' as const, text: 'Your licence details are missing. Ask your transporter to add them.' };
  return null;
}
