import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { newSessionToken } from '../../../lib/password';
import { badRequest, conflict, notFound } from '../../../errors/http-error';
import { DAY_MS } from '../../../constants/time.constants';
import { DRIVER_ROLE } from '../../../constants/carrier.constants';
import { normalisePhone } from '../../../utils/phone.utils';
import { INVITE_DAYS } from '../setup/setup.constants';

/**
 * "Invite driver to the app": makes (or reuses) the DRIVER login of one of the carrier's own, active drivers and
 * returns a one-time link where the driver sets a password. The driver then signs in with the mobile number.
 */
export async function inviteDriver(carrierId: string, by: string, driverId: string) {
  const driver = await prisma.driver.findFirst({ where: { id: driverId, carrierId } });
  if (!driver) throw notFound('That driver no longer exists.');
  if (!driver.isActive) throw conflict('Activate this driver before inviting them to the app.');
  const phone = normalisePhone(driver.phone);
  if (!phone) throw badRequest("Add the driver's 10-digit mobile number first.", { phone: 'Add a mobile number.' });
  const invite = { inviteToken: newSessionToken(), inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * DAY_MS) };
  const existing = await prisma.user.findFirst({ where: { driverId: driver.id } });
  const clash = await prisma.user.findFirst({ where: existing ? { phone, NOT: { id: existing.id } } : { phone } });
  if (clash) throw conflict('Someone already uses this mobile number.', { phone: 'This mobile number is already in use.' });
  if (existing) {
    // A new link (for a forgotten password or a lost link); the old one stops working. Nothing else about the login
    // changes until the link is used (invite.service acceptInvite takes the phone and name from the Driver record).
    await prisma.user.update({ where: { id: existing.id }, data: invite });
  } else {
    await prisma.user.create({
      data: { companyId: carrierId, name: driver.name, phone, role: DRIVER_ROLE, roles: [], language: driver.language, driverId: driver.id, ...invite },
    });
  }
  await audit(by, 'DRIVER_INVITED', { driver: driver.name, userId: existing?.id ?? null, reset: !!existing?.passwordHash });
  return { invitePath: `/invite/${invite.inviteToken}`, phone, hadLogin: !!existing?.passwordHash };
}

/** Which drivers have a login: INVITED (link not used yet) or ACTIVE (password set). */
export async function loginStates(driverIds: string[]) {
  const users = driverIds.length
    ? await prisma.user.findMany({ where: { driverId: { in: driverIds } }, select: { driverId: true, passwordHash: true, isActive: true } })
    : [];
  return new Map(users.map((u) => [u.driverId!, !u.isActive ? 'OFF' : u.passwordHash ? 'ACTIVE' : 'INVITED'] as const));
}
