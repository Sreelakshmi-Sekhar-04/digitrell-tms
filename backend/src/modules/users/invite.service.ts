import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { hashPassword, newSessionToken } from '../../lib/password';
import { audit } from '../../lib/audit';
import { tellDriverPasswordReset } from '../notifications/driver-notice';
import { normalisePhone } from '../../utils/phone.utils';
import { sessionUser } from '../../middleware/auth.middleware';
import { parseInvitePassword } from './invite.validation';

async function findInvite(token: string) {
  const user = await prisma.user.findUnique({ where: { inviteToken: token }, include: { company: true, driver: true } });
  // A switched-off driver login may open its valid link, but only while the Driver record is active.
  const usable = !!user && (user.isActive || (!!user.driverId && !!user.driver?.isActive));
  if (!user || !usable || !user.inviteExpiresAt || user.inviteExpiresAt < new Date()) {
    throw notFound('This invite link has expired or was already used. Ask your logistics head for a new one.');
  }
  return user;
}

export async function getInvite(token: string) {
  const u = await findInvite(token);
  return { invite: { name: u.name, email: u.email, phone: u.driverId ? u.phone : undefined, companyName: u.company.name, role: u.role } };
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
  });
  if (hadPassword && u.driverId) await tellDriverPasswordReset(u.driverId, requester?.name ?? 'your carrier');
  await audit(u.id, 'INVITE_ACCEPTED');
  return { token: sessionToken, user: sessionUser(u) };
}
