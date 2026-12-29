import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { badRequest, notFound } from '../../errors/http-error';
import { normalisePhone } from '../../utils/phone.utils';
import { escapeLike } from '../../utils/like.utils';
import { newInvite } from '../users/user.service';
import { clearLoginFailures } from '../auth/auth.service';
import { platformAudit } from './platform.audit';
import { inviteLinkOf, maskPhone } from './platform.companies.service';
import { FIRST_ADMIN_ROLE } from './platform.companies.validation';

const MAX_RESULTS = 25;

const statusOf = (u: { isActive: boolean; passwordHash: string | null; inviteExpiresAt: Date | null }) =>
  !u.isActive ? 'INACTIVE' : u.passwordHash ? 'ACTIVE' : 'INVITED';

/**
 * GET /people?q=: users (and fleet drivers) across companies by name, email or phone. Phones come back masked to the last
 * four digits; a phone matches only when typed in full (no prefix or partial-number search), so the list cannot be used to
 * walk through numbers. Never returns hashes or tokens.
 */
export async function searchPeople(staffId: string, q: string) {
  const s = q.trim();
  if (s.length < 3) throw badRequest('Type at least 3 characters to search.', { q: 'Type at least 3 characters.' });
  const phone = normalisePhone(s);
  const text = escapeLike(s); // a typed % or _ must not widen the search
  const or: Prisma.UserWhereInput[] = [{ name: { contains: text, mode: 'insensitive' } }, { email: { equals: text, mode: 'insensitive' } }];
  // Email: the full address, or the start of the part before the @ (3+ characters): a short fragment cannot list many addresses.
  if (!s.includes('@')) or.push({ email: { startsWith: text, mode: 'insensitive' } });
  // A driver who has not joined holds no number on the login: it is on the Driver record.
  if (phone) or.push({ phone }, { role: 'DRIVER', passwordHash: null, driver: { is: { phone } } });
  const users = await prisma.user.findMany({
    where: { OR: or },
    include: { company: { select: { id: true, name: true, type: true, status: true } }, driver: { select: { phone: true } } },
    orderBy: [{ name: 'asc' }],
    take: MAX_RESULTS,
  });
  // Fleet drivers who have no login yet (read-only rows: the carrier manages them).
  const loginless = await prisma.driver.findMany({
    where: { OR: [{ name: { contains: text, mode: 'insensitive' } }, ...(phone ? [{ phone }] : [])], user: null },
    orderBy: { name: 'asc' },
    take: MAX_RESULTS,
  });
  const carriers = new Map((await prisma.company.findMany({ where: { id: { in: loginless.map((d) => d.carrierId) } }, select: { id: true, name: true, type: true, status: true } })).map((c) => [c.id, c]));
  const result = {
    people: [
      ...users.map((u) => ({
        id: u.id,
        kind: u.role === 'DRIVER' ? 'DRIVER' : 'USER',
        name: u.name,
        email: u.email,
        phone: maskPhone(u.passwordHash ? u.phone : (u.driver?.phone ?? u.phone)),
        role: u.role,
        status: statusOf(u),
        inviteExpired: !u.passwordHash && !!u.inviteExpiresAt && u.inviteExpiresAt < new Date(),
        company: u.company,
        canAct: u.role !== 'DRIVER',
      })),
      ...loginless.map((d) => ({
        id: d.id,
        kind: 'DRIVER_NO_LOGIN',
        name: d.name,
        email: null,
        phone: maskPhone(d.phone),
        role: 'DRIVER',
        status: 'NO_LOGIN',
        inviteExpired: false,
        company: carriers.get(d.carrierId) ?? null,
        canAct: false,
      })),
    ],
    limit: MAX_RESULTS,
  };
  // The search itself is audited (query and count only: no emails or phone numbers in the row).
  const looksLikeContact = s.includes('@') || !!phone;
  await platformAudit(staffId, 'PEOPLE_SEARCH', { data: { query: looksLikeContact ? '[email or phone]' : s, results: result.people.length } });
  return result;
}

async function loadPerson(tx: Prisma.TransactionClient, userId: string) {
  const u = await tx.user.findUnique({ where: { id: userId }, include: { company: true } });
  if (!u) throw notFound('No such person.');
  return u;
}

/** Drivers are managed by their carrier (phone sign-in, Driver record): staff can only unlock them. */
const notDriver = (u: { role: string }) => {
  if (u.role === 'DRIVER') throw badRequest("Drivers are managed by their carrier. Ask the carrier's owner to do this from the fleet page.");
};

const personView = (u: { id: string; name: string; email: string | null; role: string; isActive: boolean; passwordHash: string | null; inviteExpiresAt: Date | null }) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  status: statusOf(u),
});

/** Sends a fresh invite link to someone who has not joined yet. The link is shown to staff only under the dev opt-in. */
export async function resendPersonInvite(staffId: string, userId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const u = await loadPerson(tx, userId);
    notDriver(u);
    if (u.company.status === 'SUSPENDED') throw badRequest('This company is suspended. Reactivate it first.');
    if (u.passwordHash) throw badRequest(`${u.name} has already joined. Send a password-reset link instead.`);
    if (!u.isActive) throw badRequest(`${u.name} is deactivated. Reactivate them first.`);
    const user = await tx.user.update({ where: { id: u.id }, data: newInvite() });
    await platformAudit(staffId, 'PERSON_INVITE_RESENT', { companyId: u.companyId, reason, data: { userId: u.id, email: u.email, expiresAt: user.inviteExpiresAt } }, tx);
    return { person: personView(user), ...inviteLinkOf(user.inviteToken) };
  });
}

/**
 * Password-reset link for someone who has joined: their sessions end now and a set-password link goes to their own email
 * (nothing sends email yet; staff see the link only under the dev opt-in). Staff never choose or see a password.
 */
export async function sendPersonResetLink(staffId: string, userId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const u = await loadPerson(tx, userId);
    notDriver(u);
    if (u.company.status === 'SUSPENDED') throw badRequest('This company is suspended. Reactivate it first.');
    if (!u.isActive) throw badRequest(`${u.name} is deactivated. Reactivate them first.`);
    if (!u.passwordHash) throw badRequest(`${u.name} has not joined yet. Resend their invite instead.`);
    if (!u.email) throw badRequest(`${u.name} has no email on file, so there is nowhere to send a link.`);
    const user = await tx.user.update({ where: { id: u.id }, data: newInvite() });
    const ended = await tx.session.deleteMany({ where: { userId: u.id } });
    await platformAudit(staffId, 'PERSON_RESET_LINK_SENT', { companyId: u.companyId, reason, data: { userId: u.id, email: u.email, sessionsEnded: ended.count, expiresAt: user.inviteExpiresAt } }, tx);
    return { person: personView(user), sessionsEnded: ended.count, sentTo: u.email, ...inviteLinkOf(user.inviteToken) };
  });
}

/** Forgets the failed sign-in attempts held for this person (the lockout lives in the API's memory). */
export async function unlockPerson(staffId: string, userId: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const u = await loadPerson(tx, userId);
    clearLoginFailures(u.id);
    await platformAudit(staffId, 'PERSON_UNLOCKED', { companyId: u.companyId, reason, data: { userId: u.id } }, tx);
    return { person: personView(u) };
  });
}

/** The company's top role (logistics head / owner): every company needs at least one active person who holds it. */
const holdsTopRole = (u: { role: string; roles: string[] }, top: string) => u.role === top || u.roles.includes(top);

export async function setPersonActive(staffId: string, userId: string, active: boolean, reason: string) {
  return prisma.$transaction(async (tx) => {
    const u = await loadPerson(tx, userId);
    notDriver(u);
    if (u.isActive === active) throw badRequest(active ? `${u.name} is already active.` : `${u.name} is already deactivated.`);
    if (!active) {
      const top = FIRST_ADMIN_ROLE[u.company.type];
      if (holdsTopRole(u, top)) {
        // Serialise the last-admin check per company so two parallel deactivations cannot both pass.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'platform-company-admins:' + u.companyId}))`;
        const others = await tx.user.findMany({ where: { companyId: u.companyId, isActive: true, passwordHash: { not: null }, id: { not: u.id } }, select: { role: true, roles: true } });
        if (!others.some((o) => holdsTopRole(o, top))) throw badRequest(`${u.name} is the last active ${top === 'OWNER' ? 'owner' : 'logistics head'} of ${u.company.name}. Invite or reactivate another one first.`);
      }
    }
    const user = await tx.user.update({ where: { id: u.id }, data: { isActive: active } });
    if (!active) await tx.session.deleteMany({ where: { userId: u.id } });
    await platformAudit(staffId, active ? 'PERSON_REACTIVATED' : 'PERSON_DEACTIVATED', { companyId: u.companyId, reason, data: { userId: u.id, email: u.email } }, tx);
    return { person: personView(user) };
  });
}
