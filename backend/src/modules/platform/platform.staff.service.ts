import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { hashPassword } from '../../lib/password';
import { newInvite } from '../users/user.service';
import { platformAudit } from './platform.audit';
import { hashToken } from './platform.middleware';
import { env } from '../../config/env';
import { PLATFORM_ADMIN, type PlatformRole } from './platform.constants';
import { staffPasswordProblem } from './platform.validation';

/** Staff management (platform admins only): invite, role, switch off, unlock. Every change is audited with a reason. */
type Row = { id: string; email: string; name: string; role: string; isActive: boolean; passwordHash: string | null; inviteExpiresAt: Date | null; lockedUntil: Date | null; lastLoginAt: Date | null };

const view = (u: Row) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  role: u.role,
  status: !u.isActive ? 'INACTIVE' : u.passwordHash ? 'ACTIVE' : 'INVITED',
  inviteExpired: !u.passwordHash && !!u.inviteExpiresAt && u.inviteExpiresAt < new Date(),
  locked: !!u.lockedUntil && u.lockedUntil > new Date(),
  lastLoginAt: u.lastLoginAt,
});

/** A staff invite: the plain token only goes into the link; the database holds its SHA-256 (same as sessions). */
function staffInvite() {
  const inv = newInvite();
  return { plain: inv.inviteToken, data: { inviteToken: hashToken(inv.inviteToken), inviteExpiresAt: inv.inviteExpiresAt } };
}
/** The link a new staff member opens (/admin/invite/<token>), shown only with the same dev opt-in as customer invite links. */
export const staffInviteLink = (plain: string) => (env.platformShowInviteLinks ? { invitePath: `/admin/invite/${plain}`, inviteUrl: `${env.appUrl}/admin/invite/${plain}` } : { invitePath: null, inviteUrl: null });

export async function listStaff() {
  const rows = await prisma.platformUser.findMany({ orderBy: [{ name: 'asc' }] });
  return { staff: rows.map(view) };
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Serialises role and on/off changes: taken BEFORE the target is loaded, so the "at least one working platform admin" check sees committed state. */
const lockStaffChanges = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('platform-staff-admins'))`;

async function load(tx: Tx, id: string) {
  const u = await tx.platformUser.findUnique({ where: { id } });
  if (!u) throw notFound('No such staff member.');
  return u;
}

async function assertAnotherAdmin(tx: Tx, exceptId: string) {
  const others = await tx.platformUser.count({ where: { role: PLATFORM_ADMIN, isActive: true, passwordHash: { not: null }, id: { not: exceptId } } });
  if (!others) throw badRequest('This is the last working platform admin. Invite or reactivate another admin first.');
}

export async function inviteStaff(staffId: string, input: { email: string; name: string; role: PlatformRole }, reason: string) {
  try {
    const inv = staffInvite();
    const u = await prisma.$transaction(async (tx) => {
      const created = await tx.platformUser.create({ data: { email: input.email, name: input.name, role: input.role, ...inv.data } });
      await platformAudit(staffId, 'STAFF_INVITED', { reason, data: { staffId: created.id, email: created.email, role: created.role } }, tx);
      return created;
    });
    return { staff: view(u), ...staffInviteLink(inv.plain) };
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') throw conflict('A staff member with that email already exists.', { email: 'Already a staff member.' });
    throw e;
  }
}

export async function resendStaffInvite(staffId: string, id: string, reason: string) {
  const inv = staffInvite();
  return prisma.$transaction(async (tx) => {
    const u = await load(tx, id);
    if (u.passwordHash) throw badRequest(`${u.name} has already joined.`);
    if (!u.isActive) throw badRequest(`${u.name} is switched off. Reactivate them first.`);
    // Conditional write: a join committing in parallel must not get a new live link on the joined account.
    const sent = await tx.platformUser.updateMany({ where: { id, passwordHash: null, isActive: true }, data: inv.data });
    if (sent.count !== 1) throw badRequest(`${u.name} has just joined or been switched off. Refresh the list.`);
    const n = await load(tx, id);
    await platformAudit(staffId, 'STAFF_INVITE_RESENT', { reason, data: { staffId: id, email: u.email } }, tx);
    return { staff: view(n), ...staffInviteLink(inv.plain) };
  });
}

export async function setStaffRole(staffId: string, id: string, role: PlatformRole, reason: string) {
  return prisma.$transaction(async (tx) => {
    await lockStaffChanges(tx);
    const u = await load(tx, id);
    if (u.role === role) throw badRequest(`${u.name} is already ${role === PLATFORM_ADMIN ? 'a platform admin' : 'support'}.`);
    if (u.role === PLATFORM_ADMIN && u.isActive && u.passwordHash) await assertAnotherAdmin(tx, u.id);
    const n = await tx.platformUser.update({ where: { id }, data: { role } });
    await tx.platformSession.deleteMany({ where: { platformUserId: id } });
    await platformAudit(staffId, 'STAFF_ROLE_CHANGED', { reason, before: { role: u.role }, after: { role }, data: { staffId: id, email: u.email } }, tx);
    return { staff: view(n) };
  });
}

export async function setStaffActive(staffId: string, id: string, active: boolean, reason: string) {
  return prisma.$transaction(async (tx) => {
    await lockStaffChanges(tx);
    const u = await load(tx, id);
    if (u.isActive === active) throw badRequest(active ? `${u.name} is already active.` : `${u.name} is already switched off.`);
    if (!active) {
      if (u.id === staffId) throw badRequest('You cannot switch off your own access.');
      if (u.role === PLATFORM_ADMIN && u.passwordHash) await assertAnotherAdmin(tx, u.id);
    }
    // Switching off also kills any invite link; someone who never joined needs a resend after reactivation.
    const n = await tx.platformUser.update({ where: { id }, data: active ? { isActive: true } : { isActive: false, inviteToken: null, inviteExpiresAt: u.passwordHash ? null : new Date() } });
    if (!active) await tx.platformSession.deleteMany({ where: { platformUserId: id } });
    await platformAudit(staffId, active ? 'STAFF_REACTIVATED' : 'STAFF_DEACTIVATED', { reason, data: { staffId: id, email: u.email } }, tx);
    return { staff: view(n) };
  });
}

export async function unlockStaff(staffId: string, id: string, reason: string) {
  return prisma.$transaction(async (tx) => {
    const u = await load(tx, id);
    const n = await tx.platformUser.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
    await platformAudit(staffId, 'STAFF_UNLOCKED', { reason, data: { staffId: id, email: u.email } }, tx);
    return { staff: view(n) };
  });
}

/** A new staff member opens their one-time link and sets their own password (12+ characters). Staff never set it for them. */
export async function joinWithStaffInvite(token: string, password: string) {
  const bad = () => badRequest('This invite link is not valid any more. Ask a platform admin for a new one.');
  const u = token ? await prisma.platformUser.findUnique({ where: { inviteToken: hashToken(token) } }) : null;
  if (!u || !u.isActive || !u.inviteExpiresAt || u.inviteExpiresAt < new Date()) throw bad();
  const problem = staffPasswordProblem(password);
  if (problem) throw badRequest(problem, { password: problem });
  const hash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const n = await tx.platformUser.updateMany({
      where: { id: u.id, inviteToken: hashToken(token), inviteExpiresAt: { gt: new Date() }, isActive: true, passwordHash: null },
      data: { passwordHash: hash, inviteToken: null, inviteExpiresAt: null, failedLogins: 0, lockedUntil: null },
    });
    if (n.count !== 1) throw bad();
    await platformAudit(u.id, 'STAFF_JOINED', { data: { email: u.email } }, tx);
  });
  return { ok: true };
}
