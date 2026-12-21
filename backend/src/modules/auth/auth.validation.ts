import { badRequest } from '../../errors/http-error';
import { EMAIL_RE } from './auth.constants';
import { normalisePhone } from '../../utils/phone.utils';

export interface LoginInput {
  email: string;
  /** Set instead of email for a driver (+91 and spaces allowed). */
  phone?: string;
  password: string;
}

/** Sign-in form: both fields required, email must look like an email. */
export function parseLogin(body: Record<string, unknown>): LoginInput {
  // A driver signs in with a mobile number: `phone`, or a number typed into the email box.
  const phoneRaw = body?.phone ?? (/^[+\d][\d\s()+-]*$/.test(String(body?.email ?? '').trim()) ? body?.email : null);
  if (phoneRaw) {
    const phone = normalisePhone(phoneRaw);
    const password = String(body?.password ?? '');
    const fields: Record<string, string> = {};
    if (!phone) fields.phone = 'Enter a 10-digit mobile number, e.g. 98765 43210.';
    if (!password) fields.password = 'Enter your password.';
    if (Object.keys(fields).length) throw badRequest('Please fix the highlighted fields.', fields);
    return { email: phone!, phone: phone!, password };
  }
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

/** Change password: the current one, and a new one of 8+ characters with a letter and a number (same rule as an invite). */
export function parseChangePassword(body: Record<string, unknown>) {
  const currentPassword = String(body?.currentPassword ?? '');
  const newPassword = String(body?.newPassword ?? '');
  const fields: Record<string, string> = {};
  if (!currentPassword) fields.currentPassword = 'Enter your current password.';
  if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword))
    fields.newPassword = 'Use at least 8 characters with a letter and a number.';
  else if (newPassword === currentPassword) fields.newPassword = 'Choose a password different from the current one.';
  if (Object.keys(fields).length) throw badRequest('Please fix the highlighted fields.', fields);
  return { currentPassword, newPassword };
}
