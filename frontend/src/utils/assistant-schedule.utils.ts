/**
 * The booking's schedule rules, shared by the AI's forms and the guided booking: a pickup date from today (India)
 * to 60 days ahead, a reporting time that has not passed, and a reporting time that follows the pickup date.
 */
import { istDate, nowIstLocal } from '@/utils/date.utils';

export const MAX_DAYS_AHEAD = 60;
export const REPORTING_TIMES = ['09:00', '12:00', '15:00'];
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Date quick picks: label and day (YYYY-MM-DD, India). */
export const quickDates = (): [string, string][] => [
  ['Today', istDate(0)],
  ['Tomorrow', istDate(1)],
  ['Day after', istDate(2)],
];

/** A pickup date the server accepts. */
export const pickupDateOk = (v: string) => DATE_RE.test(v) && v >= istDate(0) && v <= istDate(MAX_DAYS_AHEAD);
/** A reporting time the server accepts (not in the past). */
export const reportingOk = (v: string) => DATETIME_RE.test(v) && v >= nowIstLocal();
/** True when this time on this day has already passed. */
export const timePassed = (day: string, time: string) => `${day}T${time}` < nowIstLocal();

/**
 * Moves a chosen reporting time onto another day, keeping its time. A time that has already passed on that day is
 * not kept (it would be refused), so it is cleared and asked again.
 */
export function followDay(reporting: string, day: string, futureOnly = true): string {
  const time = reporting.split('T')[1];
  if (!time) return reporting;
  const moved = `${day}T${time}`;
  return futureOnly && moved < nowIstLocal() ? '' : moved;
}
