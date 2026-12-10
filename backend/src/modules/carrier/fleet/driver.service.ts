import { Prisma, type Driver } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../../errors/http-error';
import { driverView } from './fleet.mapper';
import { busyTrips, userNames } from './fleet.service';
import { grantPortalLogin, loginStatus, revokePortalLogin } from '../../portal-access/portal-login.service';
import { HttpError } from '../../../errors/http-error';

async function assertUniqueDriverPhone(phone: unknown, exceptId?: string) {
  if (typeof phone !== 'string') return;
  const dup = await prisma.driver.findFirst({ where: { phone, NOT: exceptId ? { id: exceptId } : undefined } });
  if (dup)
    throw conflict('A driver with this mobile is already registered.', {
      phone: 'This mobile is already used by a driver.',
    });
}

/** One licence belongs to one person, so no two drivers on DigitRell may share a number (stored normalised). */
async function assertUniqueLicence(licenceNumber: unknown, exceptId?: string) {
  if (typeof licenceNumber !== 'string' || !licenceNumber) return;
  const dup = await prisma.driver.findFirst({
    where: { licenceNumber, NOT: exceptId ? { id: exceptId } : undefined },
  });
  if (dup)
    throw conflict('A driver with this licence number is already registered.', {
      licenceNumber: 'This licence number is already used by another driver.',
    });
}

export async function loadDriver(id: string, carrierId: string) {
  const d = await prisma.driver.findFirst({ where: { id, carrierId } });
  if (!d) throw notFound('That driver no longer exists.');
  return d;
}

/** The driver as the API returns it (busy trip, who asked for a UPI change and the app login filled in). */
async function viewOf(d: Driver, carrierId: string, me: string) {
  const [busy, names, logins] = await Promise.all([busyTrips(carrierId), userNames(carrierId), loginStatus([d.userId])]);
  return driverView(d, busy.driver.get(d.id) ?? null, names, me, (d.userId && logins.get(d.userId)) || null);
}

export async function listDrivers(carrierId: string, me: string, includeInactive: boolean) {
  const [drivers, busy, names] = await Promise.all([
    prisma.driver.findMany({
      where: { carrierId, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    }),
    busyTrips(carrierId),
    userNames(carrierId),
  ]);
  const logins = await loginStatus(drivers.map((d) => d.userId));
  return drivers.map((d) => driverView(d, busy.driver.get(d.id) ?? null, names, me, (d.userId && logins.get(d.userId)) || null));
}

export async function createDriver(carrierId: string, me: string, data: Prisma.DriverUncheckedUpdateInput) {
  await assertUniqueDriverPhone(data.phone);
  await assertUniqueLicence(data.licenceNumber);
  const d = await prisma.driver.create({ data: { ...(data as Prisma.DriverUncheckedCreateInput), carrierId } });
  await audit(me, 'DRIVER_ADDED', { id: d.id, name: d.name });
  return viewOf(d, carrierId, me);
}

export async function updateDriver(
  carrierId: string,
  me: string,
  existing: Driver,
  data: Prisma.DriverUncheckedUpdateInput & { upiId?: string | null },
) {
  await assertUniqueDriverPhone(data.phone, existing.id);
  await assertUniqueLicence(data.licenceNumber, existing.id);
  const busy = await busyTrips(carrierId);
  if (data.isActive === false && busy.driver.has(existing.id)) {
    throw badRequest(`This driver is on ${busy.driver.get(existing.id)}. Deactivate them after the shipment.`);
  }

  // UPI: the first ID is saved directly (unverified). Changing an existing ID waits for a second
  // person to approve (maker-checker, carrier spec C6), so advances can't be redirected by one person.
  let upiNote: string | undefined;
  if ('upiId' in data) {
    const next = data.upiId;
    delete data.upiId;
    if (next !== existing.upiId) {
      if (!existing.upiId) {
        Object.assign(data, { upiId: next, upiVerifiedAt: null });
      } else if (!next) {
        throw badRequest('A UPI ID can be changed but not removed. Enter the new ID.');
      } else {
        Object.assign(data, { pendingUpiId: next, pendingUpiById: me });
        upiNote = 'pending';
      }
    }
  }
  const d = await prisma.$transaction(async (db) => {
    const row = await db.driver.update({ where: { id: existing.id }, data });
    // A deactivated driver loses the driver app at once.
    if (data.isActive === false && existing.isActive) await revokePortalLogin(db, existing.userId);
    return row;
  });
  await audit(
    me,
    upiNote ? 'DRIVER_UPI_CHANGE_REQUESTED' : data.isActive === false ? 'DRIVER_DEACTIVATED' : 'DRIVER_UPDATED',
    {
      id: d.id,
      changes: Object.keys(data),
      ...(upiNote ? { from: existing.upiId, to: d.pendingUpiId } : {}),
    },
  );
  return viewOf(d, carrierId, me);
}

/** A second person approves a UPI change. The new ID starts unverified. */
export async function approveUpiChange(carrierId: string, me: string, driverId: string) {
  const d = await loadDriver(driverId, carrierId);
  if (!d.pendingUpiId) throw badRequest('There is no UPI change waiting for approval.');
  if (d.pendingUpiById === me) throw forbidden('You asked for this change, so someone else must approve it.');
  const updated = await prisma.driver.update({
    where: { id: d.id },
    data: { upiId: d.pendingUpiId, upiVerifiedAt: null, pendingUpiId: null, pendingUpiById: null },
  });
  await audit(me, 'DRIVER_UPI_CHANGE_APPROVED', {
    id: d.id,
    from: d.upiId,
    to: d.pendingUpiId,
    requestedBy: d.pendingUpiById,
  });
  return viewOf(updated, carrierId, me);
}

export async function rejectUpiChange(carrierId: string, me: string, driverId: string) {
  const d = await loadDriver(driverId, carrierId);
  if (!d.pendingUpiId) throw badRequest('There is no UPI change waiting for approval.');
  const updated = await prisma.driver.update({
    where: { id: d.id },
    data: { pendingUpiId: null, pendingUpiById: null },
  });
  await audit(me, 'DRIVER_UPI_CHANGE_REJECTED', { id: d.id, rejected: d.pendingUpiId });
  return viewOf(updated, carrierId, me);
}

/** The driver whose UPI ID is about to be verified (checks it has one and is not verified yet). */
export async function loadDriverForVerify(carrierId: string, driverId: string) {
  const d = await loadDriver(driverId, carrierId);
  if (!d.upiId) throw badRequest('Add a UPI ID before verifying it.');
  if (d.upiVerifiedAt) throw badRequest('This UPI ID is already verified.');
  return d;
}

/**
 * Records that a ₹1 test payment to the UPI ID went through (spec C6). The payment itself is sent
 * outside DigitRell until a payment provider is connected, so the bank reference is required.
 */
export async function verifyUpi(carrierId: string, me: string, d: Driver, reference: string | null) {
  const updated = await prisma.driver.update({ where: { id: d.id }, data: { upiVerifiedAt: new Date() } });
  await audit(me, 'DRIVER_UPI_VERIFIED', { id: d.id, upiId: d.upiId, reference });
  return viewOf(updated, carrierId, me);
}

/**
 * Gives the driver a login to the driver app (role DRIVER). The driver then sees only trips assigned to them.
 * Returns the one-time invite link to send the driver.
 */
export async function enableDriverLogin(carrierId: string, me: string, driverId: string, email: string) {
  const d = await loadDriver(driverId, carrierId);
  if (!d.isActive) throw badRequest('This driver is deactivated. Reactivate them first.');
  const live = d.userId ? await prisma.user.findUnique({ where: { id: d.userId }, select: { isActive: true, email: true } }) : null;
  if (live?.isActive && live.email === email) throw new HttpError(409, 'ALREADY_RECORDED', 'This driver already has this login.');
  const r = await prisma.$transaction(async (db) => {
    const g = await grantPortalLogin(db, { companyId: carrierId, role: 'DRIVER', name: d.name, email, userId: d.userId });
    await db.driver.update({ where: { id: d.id }, data: { userId: g.userId } });
    return g;
  });
  await audit(me, 'DRIVER_LOGIN_ENABLED', { id: d.id, name: d.name, email, userId: r.userId });
  return { driver: await viewOf(await loadDriver(driverId, carrierId), carrierId, me), invitePath: r.invitePath };
}

/** Ends the driver's app login at once (sessions closed). The link is kept for history. */
export async function revokeDriverLogin(carrierId: string, me: string, driverId: string) {
  const d = await loadDriver(driverId, carrierId);
  const live = d.userId ? await prisma.user.findUnique({ where: { id: d.userId }, select: { isActive: true } }) : null;
  if (!live?.isActive) throw badRequest('This driver has no active login.');
  await prisma.$transaction((db) => revokePortalLogin(db, d.userId));
  await audit(me, 'DRIVER_LOGIN_REVOKED', { id: d.id, name: d.name, userId: d.userId });
  return { driver: await viewOf(d, carrierId, me) };
}
