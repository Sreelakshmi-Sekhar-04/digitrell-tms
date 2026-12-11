import { prisma } from '../../lib/prisma';
import { HttpError, unauthorized } from '../../errors/http-error';
import { newSessionToken, verifyPassword } from '../../lib/password';
import { portalLinkActive, sessionUser } from '../../middleware/auth.middleware';
import { LOCK_MINUTES, MAX_FAILURES, SESSION_HOURS } from './auth.constants';

const failures = new Map<string, number[]>();
function recent(email: string) {
  const since = Date.now() - LOCK_MINUTES * 60_000;
  const list = (failures.get(email) ?? []).filter((t) => t > since);
  failures.set(email, list);
  return list;
}
const isLockedOut = (email: string) => recent(email).length >= MAX_FAILURES;
const recordFailure = (email: string) => failures.set(email, [...recent(email), Date.now()]);

/** Checks the password, opens a 12-hour session and records the login. */
export async function login(email: string, password: string) {
  if (isLockedOut(email)) {
    throw new HttpError(
      429,
      'TOO_MANY_ATTEMPTS',
      `Too many failed sign-ins for this email. Try again in ${LOCK_MINUTES} minutes, or ask your logistics head to reset your password.`,
    );
  }
  const user = await prisma.user.findUnique({
    where: { email },
    include: { company: true, driver: true, consignee: true },
  });
  // A driver or consignee login also needs its master record linked and active.
  const ok = user && user.isActive && portalLinkActive(user) && (await verifyPassword(password, user.passwordHash));
  // Same message for unknown email and wrong password, so emails can't be discovered.
  if (!user || !ok) {
    recordFailure(email);
    throw unauthorized('Email or password is incorrect.');
  }
  failures.delete(email);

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
