import { DAY_MS } from '../../constants/time.constants';
import { isoDate } from '../../utils/format.utils';
import { istToday } from '../../utils/date.utils';
import { EXPIRY_ALERT_DAYS } from './rate-card.constants';

/** CURRENT, NOT_STARTED or EXPIRED by the card's dates (no dates = always current). */
export function validity(card: { validFrom: Date | null; validTo: Date | null }) {
  const today = istToday();
  if (card.validFrom && isoDate(card.validFrom)! > today) return 'NOT_STARTED';
  if (card.validTo && isoDate(card.validTo)! < today) return 'EXPIRED';
  return 'CURRENT';
}

/** Whole days from today (India) until the card's end date; null when it has no end date. */
export function daysToExpiry(card: { validTo: Date | null }) {
  if (!card.validTo) return null;
  return Math.round((Date.parse(isoDate(card.validTo)!) - Date.parse(istToday())) / DAY_MS);
}

/** Current card that ends within 30 days (an expired card is not "expiring"; it already behaves as expired). */
export const expiringSoon = (card: { validFrom: Date | null; validTo: Date | null }) => {
  const d = daysToExpiry(card);
  return validity(card) === 'CURRENT' && d != null && d <= EXPIRY_ALERT_DAYS;
};
