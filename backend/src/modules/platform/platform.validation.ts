import { badRequest } from '../../errors/http-error';
import { EMAIL_RE } from '../auth/auth.constants';
import { PLATFORM_MIN_PASSWORD } from './platform.constants';

/** Staff password rule: 12+ characters with a letter and a number. Used wherever a staff password is set. */
export function staffPasswordProblem(password: string): string | null {
  if (password.length < PLATFORM_MIN_PASSWORD || !/[A-Za-z]/.test(password) || !/\d/.test(password))
    return `Staff passwords are at least ${PLATFORM_MIN_PASSWORD} characters with a letter and a number.`;
  return null;
}

/** Staff sign-in form. A password shorter than the staff minimum cannot be right, so it is refused before any lookup. */
export function parsePlatformLogin(body: Record<string, unknown>) {
  const email = String(body?.email ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  const fields: Record<string, string> = {};
  if (!email) fields.email = 'Enter your DigitRell email.';
  else if (!EMAIL_RE.test(email)) fields.email = 'Enter a valid email, like name@digitrell.com.';
  if (!password) fields.password = 'Enter your password.';
  else if (password.length < PLATFORM_MIN_PASSWORD) fields.password = `Staff passwords are at least ${PLATFORM_MIN_PASSWORD} characters.`;
  if (Object.keys(fields).length) throw badRequest('Please fix the highlighted fields.', fields);
  return { email, password };
}

/** Suspending an account needs a reason (it is shown in the audit log). */
export function parseSuspend(body: Record<string, unknown>) {
  const reason = String(body?.reason ?? '').trim();
  if (reason.length < 5) throw badRequest('Please fix the highlighted fields.', { reason: 'Say why the account is suspended (5+ characters).' });
  if (reason.length > 500) throw badRequest('Please fix the highlighted fields.', { reason: 'Keep the reason under 500 characters.' });
  return { reason };
}

/** A staff action or a support view needs a reason (5-500 characters); it is written to the audit log. Body or query string. */
export function parseReason(source: Record<string, unknown> | undefined, what = 'why you are doing this') {
  const raw = source?.reason;
  const reason = (typeof raw === 'string' ? raw : '').trim();
  if (reason.length < 5) throw badRequest('Please fix the highlighted fields.', { reason: `Say ${what} (5+ characters).` });
  if (reason.length > 500) throw badRequest('Please fix the highlighted fields.', { reason: 'Keep the reason under 500 characters.' });
  return reason;
}
