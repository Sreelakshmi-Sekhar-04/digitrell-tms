import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { hashPassword, newSessionToken } from '../../lib/password';
import { audit } from '../../lib/audit';
import { tellDriverPasswordReset } from '../notifications/driver-notice';
import { tellOpenTrips } from '../driver/driver.service';
import { normalisePhone } from '../../utils/phone.utils';
import { sessionUser } from '../../middleware/auth.middleware';
import { parseInvitePassword } from './invite.validation';

async function findInvite(token: string) {
  const user = await prisma.user.findUnique({ where: { inviteToken: token }, include: { company: true, driver: true } });
  // A driver login's link works only while the Driver record is active (a switched-off login may still use it).
  const usable = !!user && (user.driverId ? !!user.driver?.isActive : user.isActive);
  if (!user || !usable || !user.inviteExpiresAt || user.inviteExpiresAt < new Date()) {
    throw notFound('This invite link has expired or was already used. Ask your logistics head for a new one.');
  }
  // A suspended company's links stop working (same message), before any password is set.
  if (user.company.status === 'SUSPENDED') throw notFound('This invite link has expired or was already used. Ask your logistics head for a new one.');
  return user;
}

export async function getInvite(token: string) {
  const u = await findInvite(token);
  // A driver's number comes from the Driver record: an unused login holds none.
  const phone = u.driver ? (normalisePhone(u.driver.phone) ?? undefined) : undefined;
  return { invite: { name: u.name, email: u.email, phone, companyName: u.company.name, role: u.role } };
}

/** Sets the invited user's password, opens a session and uses up the link. */
export async function acceptInvite(token: string, body: Record<string, unknown>) {
  const u = await findInvite(token);
  const password = parseInvitePassword(body);
  if (!u.email && !u.driverId) throw badRequest('Your invite has no email for web sign-in. Ask your logistics head to add one.');
  const sessionToken = newSessionToken();
  const hadPassword = !!u.passwordHash;
  const passwordHash = await hashPassword(password);
  // Who asked for this link (a driver's re-invite is a password reset): the latest invite audit row for this login.
  const requested = hadPassword
    ? await prisma.auditLog.findFirst({
        where: { action: 'DRIVER_INVITED', data: { path: ['userId'], equals: u.id } },
        orderBy: { createdAt: 'desc' },
      })
    : null;
  const requester = requested ? await prisma.user.findUnique({ where: { id: requested.actor }, select: { name: true } }) : null;
  await prisma.$transaction(async (tx) => {
    // Claim the link: of two parallel accepts only one updates the row; the other finds it used.
    const claim: Record<string, unknown> = { passwordHash, inviteToken: null, inviteExpiresAt: null };
    if (u.driver) {
      // The login follows the Driver record only now that the link is used.
      const phone = normalisePhone(u.driver.phone);
      if (!phone || !u.driver.isActive) throw notFound('This invite link has expired or was already used. Ask your logistics head for a new one.');
      if (await tx.user.findFirst({ where: { phone, NOT: { id: u.id } } }))
        throw conflict('Someone already uses this mobile number.', { phone: 'This mobile number is already in use.' });
      Object.assign(claim, { phone, name: u.driver.name, isActive: true });
    }
    const won = await tx.user.updateMany({
      where: { id: u.id, inviteToken: token, inviteExpiresAt: { gt: new Date() } },
      data: claim,
    });
    if (won.count !== 1) throw notFound('This invite link has expired or was already used. Ask your logistics head for a new one.');
    // The first person to join makes an INVITED company ACTIVE (staff read the status from the company, docs/admin).
    if (!u.driverId && u.company.status === 'INVITED') {
      const flipped = await tx.company.updateMany({ where: { id: u.companyId, status: 'INVITED' }, data: { status: 'ACTIVE' } });
      if (flipped.count === 1) await tx.auditLog.create({ data: { actor: u.id, actorType: 'USER', companyId: u.companyId, action: 'COMPANY_ACTIVATED', data: { via: 'invite accepted' } } });
    }
    // A new password signs the account out everywhere: every old session goes in the same transaction.
    if (hadPassword) {
      await tx.session.deleteMany({ where: { userId: u.id } });
      if (u.driverId) await audit(
        requested?.actor ?? u.id,
        'DRIVER_LOGIN_RESET',
        { driver: u.name, userId: u.id, requestedBy: requester?.name ?? null, requestedAt: requested?.createdAt ?? null },
        {},
        tx,
      );
    }
    await tx.session.create({ data: { token: sessionToken, userId: u.id, expiresAt: new Date(Date.now() + 12 * 3600_000) } });
  }).catch((e: unknown) => {
    // Someone took the driver's number between the check and the write: rolled back, so the link is not used up.
    if (u.driverId && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
      throw conflict('Someone already uses this mobile number.', { phone: 'This mobile number is already in use.' });
    throw e;
  });
  if (hadPassword && u.driverId) await tellDriverPasswordReset(u.driverId, requester?.name ?? 'your carrier');
  // First join: trips assigned before the driver had a login (not on a password reset).
  if (!hadPassword && u.driverId) await tellOpenTrips(u.id);
  await audit(u.id, 'INVITE_ACCEPTED');
  return { token: sessionToken, user: sessionUser(u) };
}
