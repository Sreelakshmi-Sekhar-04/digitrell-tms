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
