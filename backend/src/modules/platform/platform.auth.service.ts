import { prisma } from '../../lib/prisma';
import { HttpError, unauthorized } from '../../errors/http-error';
import { hashPassword, newSessionToken, verifyPassword } from '../../lib/password';
import { hashToken, staffView } from './platform.middleware';
import { platformAudit } from './platform.audit';
import { PLATFORM_LOCK_MINUTES, PLATFORM_MAX_FAILURES, PLATFORM_SESSION_HOURS } from './platform.constants';

/**
 * Unknown emails get the same lockout as real accounts (in memory), so a 429 does not reveal which staff emails exist.
 * Capped at 10,000 emails (oldest dropped first) and entries expire with the lock window, so it cannot grow without bound.
 */
const UNKNOWN_MAX_EMAILS = 10_000;
const unknownFailures = new Map<string, number[]>();
function unknownRecent(email: string) {
  const since = Date.now() - PLATFORM_LOCK_MINUTES * 60_000;
  const list = (unknownFailures.get(email) ?? []).filter((t) => t > since);
  unknownFailures.delete(email);
  if (list.length) unknownFailures.set(email, list); // re-insert = most recently used
  return list;
}
function noteUnknownFailure(email: string, now: number) {
  const list = unknownRecent(email);
  if (!unknownFailures.has(email) && unknownFailures.size >= UNKNOWN_MAX_EMAILS) {
    const since = now - PLATFORM_LOCK_MINUTES * 60_000;
    for (const [k, v] of unknownFailures) if (v[v.length - 1] <= since) unknownFailures.delete(k);
    while (unknownFailures.size >= UNKNOWN_MAX_EMAILS) unknownFailures.delete(unknownFailures.keys().next().value as string);
  }
  unknownFailures.set(email, [...list, now]);
}

let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword(newSessionToken()));

const lockedError = () =>
  new HttpError(429, 'TOO_MANY_ATTEMPTS', `Too many failed sign-ins for this email. Try again in ${PLATFORM_LOCK_MINUTES} minutes, or ask a platform admin.`);

/**
 * Takes one of the account's `PLATFORM_MAX_FAILURES` attempts in a single UPDATE (before the password is checked), so parallel
 * guesses cannot exceed the limit. False when the account is locked or has no attempts left.
 */
async function reserveAttempt(userId: string): Promise<boolean> {
  const rows = await prisma.$executeRaw`UPDATE "PlatformUser" SET "failedLogins" = "failedLogins" + 1
    WHERE "id" = ${userId} AND "failedLogins" < ${PLATFORM_MAX_FAILURES} AND ("lockedUntil" IS NULL OR "lockedUntil" <= now())`;
  if (rows === 1) return true;
  // Out of attempts but not yet marked locked (the request that used the last one may still be running): lock now.
  await lockIfSpent(userId);
  return false;
}

/** Locks the account when its attempts are used up and it is not already locked (one atomic UPDATE). True if this call locked it. */
async function lockIfSpent(userId: string): Promise<boolean> {
  const until = new Date(Date.now() + PLATFORM_LOCK_MINUTES * 60_000);
  const rows = await prisma.$executeRaw`UPDATE "PlatformUser" SET "failedLogins" = 0, "lockedUntil" = ${until}
    WHERE "id" = ${userId} AND "failedLogins" >= ${PLATFORM_MAX_FAILURES} AND ("lockedUntil" IS NULL OR "lockedUntil" <= now())`;
  return rows === 1;
}

/** Staff sign-in: takes an attempt, checks the password, and opens an 8-hour session (only its hash is stored). */
export async function platformLogin(email: string, password: string) {
  const user = await prisma.platformUser.findUnique({ where: { email } });
  const now = new Date();
  if (user ? !!user.lockedUntil && user.lockedUntil > now : unknownRecent(email).length >= PLATFORM_MAX_FAILURES) throw lockedError();
  if (user && user.isActive && user.passwordHash && !(await reserveAttempt(user.id))) throw lockedError();

  const usable = !!user && user.isActive && !!user.passwordHash;
  const passwordOk = await verifyPassword(password, (usable && user.passwordHash) || (await getDummyHash()));
  if (!usable || !passwordOk) {
    if (user && usable) {
      if (await lockIfSpent(user.id)) await platformAudit(user.id, 'PLATFORM_LOGIN_LOCKED', { data: { failures: PLATFORM_MAX_FAILURES } });
    } else if (!user) noteUnknownFailure(email, now.getTime());
    throw unauthorized('Email or password is incorrect.');
  }

  const token = newSessionToken();
  await prisma.$transaction([
    prisma.platformUser.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: now } }),
    prisma.platformSession.create({
      data: { tokenHash: hashToken(token), platformUserId: user.id, expiresAt: new Date(now.getTime() + PLATFORM_SESSION_HOURS * 3600_000), lastSeenAt: now },
    }),
  ]);
  await platformAudit(user.id, 'PLATFORM_LOGIN', { data: { channel: 'admin' } });
  return { token, user: staffView(user) };
}

/** Ends the staff session behind this token. */
export async function platformLogout(staffId: string, tokenHash: string | undefined) {
  if (!tokenHash) return;
  await prisma.platformSession.deleteMany({ where: { tokenHash } });
  await platformAudit(staffId, 'PLATFORM_LOGOUT');
}
