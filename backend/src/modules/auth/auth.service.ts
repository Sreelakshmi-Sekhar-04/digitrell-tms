import { prisma } from '../../lib/prisma';
import { HttpError, badRequest, unauthorized } from '../../errors/http-error';
import { hashPassword, newSessionToken, verifyPassword } from '../../lib/password';
import { sessionUser } from '../../middleware/auth.middleware';
import { LOCK_MINUTES, MAX_FAILURES, SESSION_HOURS } from './auth.constants';

/** One failure counter per account, however the identifier was typed; unknown identifiers share a counter per identifier. */
const failures = new Map<string, number[]>();
function recent(key: string) {
  const since = Date.now() - LOCK_MINUTES * 60_000;
  const list = (failures.get(key) ?? []).filter((t) => t > since);
  if (list.length) failures.set(key, list);
  else failures.delete(key);
  return list;
}
const isLockedOut = (key: string) => recent(key).length >= MAX_FAILURES;
const recordFailure = (key: string) => failures.set(key, [...recent(key), Date.now()]);

/** Platform staff unlock (docs/admin): forgets this user's failed sign-in and password-change attempts. */
export const clearLoginFailures = (userId: string) => {
  failures.delete(`user:${userId}`);
  failures.delete(`pw:${userId}`);
};

/** Verified when the account is missing or unusable, so the response time does not reveal which accounts exist. */
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword(newSessionToken()));

/** Checks the password, opens a 12-hour session and records the login. Phone sign-in is for drivers only. */
export async function login(email: string, password: string, phone?: string) {
  const found = phone
    ? await prisma.user.findUnique({ where: { phone }, include: { company: true, driver: true } })
    : await prisma.user.findUnique({ where: { email }, include: { company: true, driver: true } });
  // A driver signs in only by phone (and only a driver can), and only while the Driver record is active.
  const user = found && (phone ? found.role === 'DRIVER' : found.role !== 'DRIVER') ? found : null;
  const key = user ? `user:${user.id}` : `id:${phone ?? email}`;
  if (isLockedOut(key)) {
    throw new HttpError(
      429,
      'TOO_MANY_ATTEMPTS',
      `Too many failed sign-ins for ${phone ? 'this mobile number' : 'this email'}. Try again in ${LOCK_MINUTES} minutes, or ask ${
        phone ? 'your carrier' : 'your logistics head'
      } to reset your password.`,
    );
  }
  const driverOk = !user || user.role !== 'DRIVER' || (!!user.driver?.isActive && user.driver.carrierId === user.companyId);
  // A company suspended by DigitRell staff (docs/admin) cannot sign in: same message as a wrong password.
  const usable = !!user && user.isActive && driverOk && user.company.status !== 'SUSPENDED';
  // Always one password check, against a dummy hash when there is no usable account.
  const passwordOk = await verifyPassword(password, (usable && user.passwordHash) || (await getDummyHash()));
  // Same message for unknown account and wrong password, so accounts can't be discovered.
  if (!usable || !user.passwordHash || !passwordOk) {
    recordFailure(key);
    throw unauthorized(phone ? 'Mobile number or password is incorrect.' : 'Email or password is incorrect.');
  }
  failures.delete(key);

  const token = newSessionToken();
  await prisma.session.create({
    data: { token, userId: user.id, expiresAt: new Date(Date.now() + SESSION_HOURS * 3600_000) },
  });
  await prisma.auditLog.create({ data: { actor: user.id, action: 'LOGIN', data: { channel: 'web' } } });
  return { token, user: sessionUser(user) };
}

/** Ends the session behind this token. */
export async function logout(token: string | undefined) {
  await prisma.session.deleteMany({ where: { token } });
}

/**
 * Changes the signed-in user's own password (any role). Needs the current password. Every other session of this
 * user ends; the one in use stays. A wrong current password is a 400 (not a 401), so the app does not sign out.
 */
export async function changePassword(userId: string, sessionToken: string | undefined, current: string, next: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const key = `pw:${userId}`;
  if (isLockedOut(key)) throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `Too many wrong attempts. Try again in ${LOCK_MINUTES} minutes.`);
  if (!user || !(await verifyPassword(current, user.passwordHash))) {
    recordFailure(key);
    throw badRequest('Your current password is not right.', { currentPassword: 'That is not your current password.' });
  }
  failures.delete(key);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next) } });
  await prisma.session.deleteMany({ where: { userId: user.id, ...(sessionToken ? { token: { not: sessionToken } } : {}) } });
  await prisma.auditLog.create({ data: { actor: user.id, action: 'PASSWORD_CHANGED', data: { channel: 'self' } } });
  return { ok: true };
}
