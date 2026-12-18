import { env } from '../../config/env';
import { HttpError } from '../../errors/http-error';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Send times per user, newest last. In memory, so limits are per API instance (like the sign-in throttle). */
const sent = new Map<string, number[]>();

/** Counts one message for the user, or throws 429 when they are over the per-minute rate or daily quota. */
export function checkUsage(userId: string, now = Date.now()) {
  const times = (sent.get(userId) ?? []).filter((t) => now - t < DAY_MS);
  if (times.length >= env.assistantDailyQuota) {
    throw new HttpError(
      429,
      'ASSISTANT_DAILY_QUOTA',
      'You have reached the daily limit for the assistant. Try again tomorrow.',
    );
  }
  if (times.filter((t) => now - t < MINUTE_MS).length >= env.assistantRatePerMin) {
    throw new HttpError(
      429,
      'ASSISTANT_RATE_LIMITED',
      'You are sending messages too fast. Wait a minute and try again.',
    );
  }
  times.push(now);
  sent.set(userId, times);
}

/**
 * A message the understanding step already counted and handed to the AI chat ("chat"): the AI turn for the same user
 * and text within PREPAID_MS uses this up instead of counting again. Server-side only; nothing the browser sends can
 * skip a count, and each mark is good for one turn.
 */
const PREPAID_MS = 30_000;
const prepaid = new Map<string, { text: string; at: number }[]>();

export function markCounted(userId: string, text: string, now = Date.now()) {
  const marks = (prepaid.get(userId) ?? []).filter((m) => now - m.at < PREPAID_MS);
  marks.push({ text: text.trim(), at: now });
  prepaid.set(userId, marks.slice(-5));
}

/** Like checkUsage, but a matching fresh mark from markCounted is used up instead of counting the message again. */
export function checkUsageFor(userId: string, text: string, now = Date.now()) {
  const marks = (prepaid.get(userId) ?? []).filter((m) => now - m.at < PREPAID_MS);
  const i = marks.findIndex((m) => m.text === text.trim());
  if (i >= 0) {
    marks.splice(i, 1);
    prepaid.set(userId, marks);
    return;
  }
  checkUsage(userId, now);
}
