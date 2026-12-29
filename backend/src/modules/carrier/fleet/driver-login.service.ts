import type { Driver, Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { newSessionToken } from '../../../lib/password';
import { HttpError, badRequest, conflict, notFound } from '../../../errors/http-error';
import { DAY_MS } from '../../../constants/time.constants';
import { DRIVER_ROLE } from '../../../constants/carrier.constants';
import { normalisePhone } from '../../../utils/phone.utils';
import { INVITE_DAYS } from '../setup/setup.constants';

/** A fresh one-time link; setting it on a login stops the previous link working. */
const newInvite = () => ({ inviteToken: newSessionToken(), inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * DAY_MS) });
const invitePathOf = (token: string) => `/invite/${token}`;

/**
 * The DRIVER login of one driver, before a password is set. It holds no mobile number: `phone` is unique across the
 * platform, so it is filled from the Driver record only when the link is used (invite.service acceptInvite).
 */
const driverUser = (carrierId: string, driver: Driver, invite: ReturnType<typeof newInvite>) => ({
  companyId: carrierId,
  name: driver.name,
  phone: null,
  role: DRIVER_ROLE,
  roles: [],
  language: driver.language,
  driverId: driver.id,
  ...invite,
});

export type AppLogin = { invitePath: string; phone: string } | { invitePath: null; reason: string };

/**
 * The login made together with a new driver, inside the same transaction. A mobile number that already belongs to
 * another login must not lose the driver: the driver is saved without one. The reason never says whose number it is.
 */
export async function createDriverLogin(tx: Prisma.TransactionClient, carrierId: string, by: string, driver: Driver): Promise<AppLogin> {
  const phone = normalisePhone(driver.phone);
  if (!driver.isActive) return { invitePath: null, reason: 'No app login was made because the driver is not active.' };
  if (!phone) return { invitePath: null, reason: "No app login was made. Add the driver's 10-digit mobile number, then invite them." };
  if (await tx.user.findFirst({ where: { phone }, select: { id: true } }))
    return {
      invitePath: null,
      reason: 'No app login was made because this mobile number is already in use for another login. To give the driver the app, save a different mobile number and invite them.',
    };
  const invite = newInvite();
  const user = await tx.user.create({ data: driverUser(carrierId, driver, invite) });
  await audit(by, 'DRIVER_INVITED', { driver: driver.name, userId: user.id, reset: false }, {}, tx);
  return { invitePath: invitePathOf(invite.inviteToken), phone };
}

/** What the carrier must be told after a driver's number changed or the driver was switched off. */
export type AppNotice = { linkStopped: boolean; stillSignsInWith: string | null };

/**
 * Ends an unused (or reset) link, in the transaction of that driver change, so a link sent to a wrong number cannot be
 * used. A login with a password keeps working, with its old number until a new link is used; one without releases any
 * number it still holds. The login row is locked first, so an accept running in parallel is seen. Lock order is Driver
 * (the caller's update) then User; acceptInvite locks only the User row.
 */
export async function cancelAppLink(tx: Prisma.TransactionClient, driverId: string, newPhone: string | null): Promise<AppNotice | undefined> {
  await tx.$queryRaw`SELECT id FROM "User" WHERE "driverId" = ${driverId} FOR UPDATE`;
  const u = await tx.user.findUnique({ where: { driverId } });
  if (!u) return undefined;
  const linkStopped = !!u.inviteToken && !!u.inviteExpiresAt && u.inviteExpiresAt > new Date();
  await tx.user.update({ where: { id: u.id }, data: { inviteToken: null, inviteExpiresAt: null, ...(u.passwordHash ? {} : { phone: null }) } });
  const stillSignsInWith = newPhone && u.passwordHash && u.phone !== newPhone ? u.phone : null;
  return linkStopped || stillSignsInWith ? { linkStopped, stillSignsInWith } : undefined;
}

/**
 * "Invite driver to the app": makes (or reuses) the DRIVER login of one of the carrier's own, active drivers and
 * returns a one-time link where the driver sets a password. The driver then signs in with the mobile number.
 * `onlyIfNotJoined` (the chat's one-tap invite, which can be tapped long after it was offered): never a password reset.
 */
export async function inviteDriver(carrierId: string, by: string, driverId: string, onlyIfNotJoined = false) {
  const driver = await prisma.driver.findFirst({ where: { id: driverId, carrierId } });
  if (!driver) throw notFound('That driver no longer exists.');
  if (!driver.isActive) throw conflict('Activate this driver before inviting them to the app.');
  const phone = normalisePhone(driver.phone);
  if (!phone) throw badRequest("Add the driver's 10-digit mobile number first.", { phone: 'Add a mobile number.' });
  const invite = newInvite();
  const existing = await prisma.user.findFirst({ where: { driverId: driver.id } });
  const clash = await prisma.user.findFirst({ where: existing ? { phone, NOT: { id: existing.id } } : { phone } });
  if (clash) throw conflict('Someone already uses this mobile number.', { phone: 'This mobile number is already in use.' });
  if (existing) {
    // A new link (for a forgotten password or a lost link); the old one stops working. Nothing else about the login
    // changes until the link is used (invite.service acceptInvite takes the phone and name from the Driver record).
    // A login nobody has joined holds no number (older ones may still do: released here).
    if (onlyIfNotJoined) {
      // One conditional write: a driver who joins at the same moment is not handed a reset link.
      const made = await prisma.user.updateMany({ where: { id: existing.id, passwordHash: null }, data: invite });
      if (made.count !== 1) throw new HttpError(409, 'ALREADY_JOINED', `${driver.name} is already on the app.`);
    } else await prisma.user.update({ where: { id: existing.id }, data: invite });
    // Checked at write time: a login that has just joined keeps its number.
    await prisma.user.updateMany({ where: { id: existing.id, passwordHash: null }, data: { phone: null } });
  }
  const userId = existing?.id ?? (await prisma.user.create({ data: driverUser(carrierId, driver, invite) })).id;
  await audit(by, 'DRIVER_INVITED', { driver: driver.name, userId, reset: !!existing?.passwordHash });
  return { invitePath: invitePathOf(invite.inviteToken), phone, hadLogin: !!existing?.passwordHash };
}

/** Which drivers have a login: INVITED (link not used yet) or ACTIVE (password set). */
export async function loginStates(driverIds: string[]) {
  const users = driverIds.length
    ? await prisma.user.findMany({ where: { driverId: { in: driverIds } }, select: { driverId: true, passwordHash: true, isActive: true } })
    : [];
  return new Map(users.map((u) => [u.driverId!, !u.isActive ? 'OFF' : u.passwordHash ? 'ACTIVE' : 'INVITED'] as const));
}
