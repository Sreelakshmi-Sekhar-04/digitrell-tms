import { DAY_MS, IST_OFFSET_MS, IST_TIME_ZONE } from '../constants/time.constants';

/** Now, shifted so its UTC fields read as India time (for slicing dates and times). */
export const istNow = () => new Date(Date.now() + IST_OFFSET_MS);

/** Today in India as YYYY-MM-DD, optionally `addDays` ahead. */
export const istToday = (addDays = 0) =>
  new Date(Date.now() + IST_OFFSET_MS + addDays * DAY_MS).toISOString().slice(0, 10);

/** The India calendar day of an instant, as YYYY-MM-DD. */
export const istDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: IST_TIME_ZONE });

/** An instant as "YYYY-MM-DD HH:mm" India time (CSV exports). */
export const istDateTime = (d: Date | string) =>
  new Date(new Date(d).getTime() + IST_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');

/** Midnight UTC of today's UTC date (how calendar dates are stored). */
export const utcToday = () => new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
