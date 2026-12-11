import { prisma } from '../../lib/prisma';
import { badRequest, notFound } from '../../errors/http-error';
import { hashPassword, newSessionToken } from '../../lib/password';
import { audit } from '../../lib/audit';
import { portalLinkActive, sessionUser } from '../../middleware/auth.middleware';
import { parseInvitePassword } from './invite.validation';

async function findInvite(token: string) {
  const user = await prisma.user.findUnique({
    where: { inviteToken: token },
    include: { company: true, driver: true, consignee: true },
  });
  if (
    !user ||
    !user.isActive ||
    !portalLinkActive(user) ||
    !user.inviteExpiresAt ||
    user.inviteExpiresAt < new Date()
  ) {
    throw notFound('This invite link has expired or was already used. Ask your logistics head for a new one.');
  }
  return user;
}

export async function getInvite(token: string) {
  const u = await findInvite(token);
  return { invite: { name: u.name, email: u.email, companyName: u.company.name, role: u.role } };
}

/** Sets the invited user's password, opens a session and uses up the link. */
export async function acceptInvite(token: string, body: Record<string, unknown>) {
  const u = await findInvite(token);
  const password = parseInvitePassword(body);
  if (!u.email) throw badRequest('Your invite has no email for web sign-in. Ask your logistics head to add one.');
  const sessionToken = newSessionToken();
  await prisma.$transaction([
    prisma.user.update({
      where: { id: u.id },
      data: { passwordHash: await hashPassword(password), inviteToken: null, inviteExpiresAt: null },
    }),
    prisma.session.create({
      data: { token: sessionToken, userId: u.id, expiresAt: new Date(Date.now() + 12 * 3600_000) },
    }),
  ]);
  await audit(u.id, 'INVITE_ACCEPTED');
  return { token: sessionToken, user: sessionUser(u) };
}
