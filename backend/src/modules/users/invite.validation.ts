import { badRequest } from '../../errors/http-error';

/** The password an invited user sets: 8+ characters with a letter and a number. */
export function parseInvitePassword(body: Record<string, unknown>): string {
  const password = String(body?.password ?? '');
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw badRequest('Please fix the highlighted fields.', {
      password: 'Use at least 8 characters with a letter and a number.',
    });
  }
  return password;
}
