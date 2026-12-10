import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { conflict } from '../../errors/http-error';
import { newSessionToken } from '../../lib/password';
import { INVITE_DAYS } from '../users/user.constants';
import { DAY_MS } from '../../constants/time.constants';

/**
 * Logins for the field apps (DRIVER, CONSIGNEE). The login is a normal User of the company with one portal role and
 * an invite link to set the password, so sign-in, sessions and deactivation work exactly as for desk users. It is
 * managed from the Driver or Consignee record, never from the Users screens (those hide portal users).
 */

type Tx = Prisma.TransactionClient;

async function assertEmailFree(email: string, exceptUserId: string | null, db: Tx) {
  const dup = await db.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' }, NOT: exceptUserId ? { id: exceptUserId } : undefined },
  });
  if (dup) throw conflict('Someone already signs in with this email.', { email: 'This email is already in use.' });
}

/**
 * Gives (or gives back) a login. An existing linked user is reactivated (its email updated); otherwise a user is
 * created. A user who never set a password gets a fresh invite link, which is returned to show once.
 */
export async function grantPortalLogin(
  db: Tx,
  d: { companyId: string; role: 'DRIVER' | 'CONSIGNEE'; name: string; email: string; userId: string | null },
) {
  await assertEmailFree(d.email, d.userId, db);
  const invite = () => ({
    inviteToken: newSessionToken(),
    inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * DAY_MS),
  });
  const existing = d.userId ? await db.user.findFirst({ where: { id: d.userId, companyId: d.companyId } }) : null;
  const user = existing
    ? await db.user.update({
        where: { id: existing.id },
        data: { email: d.email, name: d.name, isActive: true, ...(existing.passwordHash ? {} : invite()) },
      })
    : await db.user.create({
        data: { companyId: d.companyId, name: d.name, email: d.email, role: d.role, roles: [], ...invite() },
      });
  return { userId: user.id, invitePath: user.inviteToken ? `/invite/${user.inviteToken}` : null };
}

/** Ends a login at once: the user is deactivated and every open session is deleted. */
export async function revokePortalLogin(db: Tx, userId: string | null) {
  if (!userId) return;
  await db.user.update({ where: { id: userId }, data: { isActive: false } });
  await db.session.deleteMany({ where: { userId } });
}

/** How a linked login stands, for the master screens. */
export async function loginStatus(userIds: (string | null)[]) {
  const ids = userIds.filter((x): x is string => !!x);
  const users = ids.length
    ? await prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, email: true, isActive: true, passwordHash: true, inviteToken: true },
      })
    : [];
  return new Map(
    users.map((u) => [
      u.id,
      {
        email: u.email,
        state: !u.isActive ? 'REVOKED' : u.passwordHash ? 'ACTIVE' : 'INVITED',
        invitePath: u.isActive && !u.passwordHash && u.inviteToken ? `/invite/${u.inviteToken}` : null,
      } as const,
    ]),
  );
}
