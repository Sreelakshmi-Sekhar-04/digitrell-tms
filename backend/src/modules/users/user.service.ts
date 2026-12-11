import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { newSessionToken } from '../../lib/password';
import { toNumber } from '../../utils/number.utils';
import { DAY_MS } from '../../constants/time.constants';
import { INVITE_DAYS } from './user.constants';
import { toUserView } from './user.mapper';
import { INTERNAL_USER } from '../../constants/permission.constants';
import { parseNewUser, parseUserUpdate } from './user.validation';

const newInvite = () => ({
  inviteToken: newSessionToken(),
  inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * DAY_MS),
});

async function assertUniqueContact(email: string | null, phone: string | null, exceptId?: string) {
  const or: Prisma.UserWhereInput[] = [];
  if (email) or.push({ email });
  if (phone) or.push({ phone });
  if (!or.length) return;
  const dup = await prisma.user.findFirst({ where: { OR: or, NOT: exceptId ? { id: exceptId } : undefined } });
  if (!dup) return;
  if (email && dup.email === email)
    throw conflict('Someone already uses this email.', { email: 'This email is already in use.' });
  throw conflict('Someone already uses this mobile number.', {
    phone: 'This mobile number is already in use.',
  });
}

export async function listUsers(companyId: string) {
  const users = await prisma.user.findMany({
    where: { companyId, ...INTERNAL_USER },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
  });
  return { users: users.map(toUserView) };
}

/** Invites a new user: validates the form, creates the user with a one-time invite link. */
export async function inviteUser(companyId: string, actorId: string, body: Record<string, unknown>) {
  const actor = await prisma.user.findUniqueOrThrow({ where: { id: actorId } });
  const { name, phone, email, role, approvalLimit, language } = parseNewUser(body, toNumber(actor.approvalLimit));
  await assertUniqueContact(email, phone);
  const user = await prisma.user.create({
    data: {
      companyId,
      name,
      phone,
      email,
      role,
      language,
      approvalLimit: approvalLimit != null ? new Prisma.Decimal(approvalLimit) : null,
      ...newInvite(),
    },
  });
  await audit(actorId, 'USER_INVITED', { id: user.id, role: user.role, approvalLimit });
  return { user: toUserView(user), invitePath: `/invite/${user.inviteToken}` };
}

export async function updateUser(companyId: string, actorId: string, id: string, body: Record<string, unknown>) {
  const target = await prisma.user.findFirst({ where: { id, companyId, ...INTERNAL_USER } });
  if (!target) throw notFound('That user no longer exists.');
  const actor = await prisma.user.findUniqueOrThrow({ where: { id: actorId } });
  const self = target.id === actor.id;
  const data = parseUserUpdate(body, target, toNumber(actor.approvalLimit), self);
  await assertUniqueContact((data.email as string) ?? null, (data.phone as string) ?? null, target.id);
  const user = await prisma.user.update({ where: { id: target.id }, data });
  if (data.isActive === false) await prisma.session.deleteMany({ where: { userId: user.id } });
  await audit(actorId, data.isActive === false ? 'USER_DEACTIVATED' : 'USER_UPDATED', {
    id: user.id,
    changes: Object.keys(data),
  });
  return { user: toUserView(user) };
}

/** A fresh invite link for someone who has not joined yet. */
export async function reinviteUser(companyId: string, actorId: string, id: string) {
  const target = await prisma.user.findFirst({ where: { id, companyId, ...INTERNAL_USER } });
  if (!target) throw notFound('That user no longer exists.');
  if (target.passwordHash) throw badRequest(`${target.name} has already joined.`);
  if (!target.isActive) throw badRequest(`${target.name} is deactivated. Reactivate them first.`);
  const user = await prisma.user.update({ where: { id: target.id }, data: newInvite() });
  await audit(actorId, 'USER_REINVITED', { id: user.id });
  return { user: toUserView(user), invitePath: `/invite/${user.inviteToken}` };
}
