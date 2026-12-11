import type { User } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { newSessionToken } from '../../lib/password';
import { DAY_MS } from '../../constants/time.constants';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { Validator } from '../../validation/validator';
import { INVITE_DAYS } from './user.constants';

/**
 * Portal logins for drivers (carrier master) and consignees (shipper master). A master record never gets a
 * login by itself: an internal user grants it, the person sets a password from a one-time invite link,
 * and revoking (or deactivating the master record) ends every session at once.
 */

export type AccessStatus = 'NONE' | 'INVITED' | 'ACTIVE' | 'REVOKED';

export interface AccessView {
  userId: string | null;
  name: string | null;
  email: string | null;
  status: AccessStatus;
  invitePath: string | null;
}

const newInvite = () => ({
  inviteToken: newSessionToken(),
  inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * DAY_MS),
});

export function accessView(u: User | null | undefined): AccessView {
  if (!u) return { userId: null, name: null, email: null, status: 'NONE', invitePath: null };
  const status: AccessStatus = !u.isActive ? 'REVOKED' : u.passwordHash ? 'ACTIVE' : 'INVITED';
  return {
    userId: u.id,
    name: u.name,
    email: u.email,
    status,
    invitePath: status === 'INVITED' && u.inviteToken ? `/invite/${u.inviteToken}` : null,
  };
}

/** The sign-in email for a portal login (the only identifier the login screen takes). */
export function parseAccessBody(body: Record<string, unknown>, fallbackEmail: string | null, needName = false) {
  const v = new Validator({ email: body.email ?? fallbackEmail ?? '', name: body.name });
  const email = v.email('email', 'the sign-in email', { required: true });
  const name = needName ? v.text('name', "the person's name", { required: true, max: 80 }) : null;
  v.done();
  return { email: email!.toLowerCase(), name };
}

async function assertEmailFree(email: string, exceptId?: string) {
  const dup = await prisma.user.findFirst({ where: { email, NOT: exceptId ? { id: exceptId } : undefined } });
  if (dup) throw conflict('Someone already uses this email.', { email: 'This email is already in use.' });
}

/** Gives a driver a login to the driver portal (or a fresh link / reactivation for an existing one). */
export async function grantDriverAccess(
  carrierId: string,
  byId: string,
  driverId: string,
  body: Record<string, unknown>,
) {
  const driver = await prisma.driver.findFirst({ where: { id: driverId, carrierId }, include: { user: true } });
  if (!driver) throw notFound('That driver no longer exists.');
  if (!driver.isActive) throw badRequest(`${driver.name} is deactivated. Reactivate the driver first.`);
  const { email } = parseAccessBody(body, driver.user?.email ?? driver.email);
  let user: User;
  if (driver.user) {
    if (driver.user.isActive && driver.user.passwordHash && driver.user.email === email)
      throw conflict(`${driver.name} already has driver app access.`);
    await assertEmailFree(email, driver.user.id);
    // A revoked login (or a new email) starts over with a fresh invite: the old password no longer works.
    const keep = driver.user.isActive && !!driver.user.passwordHash && driver.user.email === email;
    user = await prisma.user.update({
      where: { id: driver.user.id },
      data: { email, isActive: true, ...(keep ? {} : { passwordHash: null, ...newInvite() }) },
    });
  } else {
    await assertEmailFree(email);
    user = await prisma.user.create({
      data: {
        companyId: carrierId,
        name: driver.name,
        email,
        role: 'DRIVER',
        language: driver.language,
        driverId: driver.id,
        ...newInvite(),
      },
    });
  }
  if (!driver.email) await prisma.driver.update({ where: { id: driver.id }, data: { email } });
  await audit(byId, 'DRIVER_ACCESS_GRANTED', { driverId: driver.id, userId: user.id });
  return accessView(user);
}

/** Ends a driver's portal access at once (sessions dropped). The driver record and history stay. */
export async function revokeDriverAccess(carrierId: string, byId: string, driverId: string) {
  const driver = await prisma.driver.findFirst({ where: { id: driverId, carrierId }, include: { user: true } });
  if (!driver) throw notFound('That driver no longer exists.');
  if (!driver.user || !driver.user.isActive) throw badRequest(`${driver.name} has no driver app access.`);
  const user = await prisma.user.update({
    where: { id: driver.user.id },
    data: { isActive: false, inviteToken: null, inviteExpiresAt: null },
  });
  await prisma.session.deleteMany({ where: { userId: user.id } });
  await audit(byId, 'DRIVER_ACCESS_REVOKED', { driverId: driver.id, userId: user.id });
  return accessView(user);
}

/** Adds a login for one contact of a consignee (a consignee may have several people receiving). */
export async function grantConsigneeAccess(
  shipperId: string,
  byId: string,
  consigneeId: string,
  body: Record<string, unknown>,
) {
  const c = await prisma.consignee.findFirst({ where: { id: consigneeId, shipperId } });
  if (!c) throw notFound('That consignee no longer exists.');
  if (!c.isActive) throw badRequest(`${c.name} is inactive. Make it active first.`);
  const { email, name } = parseAccessBody({ name: c.contactName ?? c.name, ...body }, c.email, true);
  const existing = await prisma.user.findFirst({ where: { email, consigneeId: c.id } });
  let user: User;
  if (existing) {
    if (existing.isActive && existing.passwordHash) throw conflict(`${email} already has access for ${c.name}.`);
    // Re-granting a revoked login sends a fresh invite: the old password no longer works.
    user = await prisma.user.update({
      where: { id: existing.id },
      data: { isActive: true, name: name!, passwordHash: null, ...newInvite() },
    });
  } else {
    await assertEmailFree(email);
    user = await prisma.user.create({
      data: { companyId: shipperId, name: name!, email, role: 'CONSIGNEE', consigneeId: c.id, ...newInvite() },
    });
  }
  await audit(byId, 'CONSIGNEE_ACCESS_GRANTED', { consigneeId: c.id, userId: user.id });
  return accessView(user);
}

export async function revokeConsigneeAccess(shipperId: string, byId: string, consigneeId: string, userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, consigneeId, companyId: shipperId, role: 'CONSIGNEE' },
  });
  if (!user) throw notFound('That login no longer exists.');
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { isActive: false, inviteToken: null, inviteExpiresAt: null },
  });
  await prisma.session.deleteMany({ where: { userId: user.id } });
  await audit(byId, 'CONSIGNEE_ACCESS_REVOKED', { consigneeId, userId: user.id });
  return accessView(updated);
}

/** Ends every portal session of a master record that was just deactivated. */
export async function dropPortalSessions(where: { driverId?: string; consigneeId?: string }) {
  const users = await prisma.user.findMany({ where, select: { id: true } });
  if (users.length) await prisma.session.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
}
