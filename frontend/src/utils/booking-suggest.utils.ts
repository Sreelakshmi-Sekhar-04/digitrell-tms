/**
 * Suggestions for a new booking from the user's history, shared by the chat and the Book a shipment page: the next
 * pickup date and time a repeat or a familiar shipment should start from. A past date is never reused.
 */
import { istDate, nowIstLocal } from '@/utils/date.utils';
import { friendlyDay, timeLabel } from '@/utils/assistant-talk/parse';

/** The reporting time used when the user has no usual one. */
export const DEFAULT_TIME = '09:00';
/** A same-day suggestion needs this much time before the truck reports. */
const LEAD_MINUTES = 120;

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/**
 * The next valid pickup: today at the usual time if that is still at least two hours away, else tomorrow at that time.
 * Returns the day (YYYY-MM-DD, India) and the reporting time (YYYY-MM-DDTHH:mm).
 */
export function nextPickup(usualTime?: string | null): { date: string; time: string; reportingAt: string } {
  const time = usualTime && /^\d{2}:\d{2}$/.test(usualTime) ? usualTime : DEFAULT_TIME;
  const now = nowIstLocal(); // YYYY-MM-DDTHH:mm
  const today = istDate(0);
  const nowMin = minutes(now.slice(11, 16));
  const date = minutes(time) - nowMin >= LEAD_MINUTES ? today : istDate(1);
  return { date, time, reportingAt: `${date}T${time}` };
}

/** "Tomorrow, 9:00 am" or "20 Dec, 3:00 pm": how a suggested pickup is said. */
export const pickupWords = (date: string, time: string): string => `${friendlyDay(date)}, ${timeLabel(time)}`;
