import { badRequest } from '../../errors/http-error';
import { EMAIL_RE } from './auth.constants';

export interface LoginInput {
  email: string;
  password: string;
}

/** Sign-in form: both fields required, email must look like an email. */
export function parseLogin(body: Record<string, unknown>): LoginInput {
  const email = String(body?.email ?? '')
    .trim()
    .toLowerCase();
  const password = String(body?.password ?? '');
  const fields: Record<string, string> = {};
  if (!email) fields.email = 'Enter your work email.';
  else if (!EMAIL_RE.test(email)) fields.email = 'Enter a valid email, like name@company.com.';
  if (!password) fields.password = 'Enter your password.';
  if (Object.keys(fields).length) throw badRequest('Please fix the highlighted fields.', fields);
  return { email, password };
}
