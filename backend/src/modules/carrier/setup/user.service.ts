import type { Prisma, User } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { newSessionToken } from '../../../lib/password';
import { badRequest, conflict, notFound } from '../../../errors/http-error';
import { DAY_MS } from '../../../constants/time.constants';
import { rolesOf } from '../../../utils/carrier.utils';
import { INVITE_DAYS } from './setup.constants';
import { userView } from './user.mapper';
import { INTERNAL_USER } from '../../../constants/permission.constants';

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
  return users.map(userView);
}

export async function inviteUser(
  companyId: string,
  by: string,
  input: { name: string; phone: string | null; email: string | null; roles: string[]; language: string },
) {
  const { name, phone, email, roles, language } = input;
  await assertUniqueContact(email, phone);
  const user = await prisma.user.create({
    data: { companyId, name, phone, email, role: roles[0], roles: roles.slice(1), language, ...newInvite() },
  });
  await audit(by, 'USER_INVITED', { id: user.id, roles });
  return { user: userView(user), invitePath: `/invite/${user.inviteToken}` };
}

export async function loadUser(id: string, companyId: string) {
  const target = await prisma.user.findFirst({ where: { id, companyId, ...INTERNAL_USER } });
  if (!target) throw notFound('That user no longer exists.');
  return target;
}

export async function updateUser(
  companyId: string,
  by: string,
  target: User,
  data: Prisma.UserUpdateInput,
  roles: string[],
) {
  const self = target.id === by;
  if (self && (data.isActive === false || !roles.includes('OWNER'))) {
    throw badRequest("You can't deactivate yourself or remove your own owner role. Ask another owner.");
  }
  // The company must always keep at least one active owner.
  const losesOwner =
    rolesOf(target).includes('OWNER') && target.isActive && (data.isActive === false || !roles.includes('OWNER'));
  if (losesOwner) {
    const owners = await prisma.user.findMany({ where: { companyId, isActive: true, NOT: { id: target.id } } });
    if (!owners.some((u) => rolesOf(u).includes('OWNER')))
      throw badRequest('Your company needs at least one active owner.');
  }
  await assertUniqueContact((data.email as string) ?? null, (data.phone as string) ?? null, target.id);
  const user = await prisma.user.update({ where: { id: target.id }, data });
  if (data.isActive === false) await prisma.session.deleteMany({ where: { userId: user.id } });
  await audit(by, data.isActive === false ? 'USER_DEACTIVATED' : 'USER_UPDATED', {
    id: user.id,
    changes: Object.keys(data),
    before: { roles: rolesOf(target) },
  });
  return userView(user);
}
