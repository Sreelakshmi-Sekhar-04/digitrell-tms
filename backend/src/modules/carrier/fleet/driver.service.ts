import { Prisma, type Driver } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { badRequest, conflict, forbidden, notFound } from '../../../errors/http-error';
import { driverView } from './fleet.mapper';
import { busyTrips, userNames } from './fleet.service';
import { cancelAppLink, createDriverLogin, loginStates } from './driver-login.service';
import { notifyDriver, shortTitle } from '../../notifications/notification.service';
import { NOTICE } from '../../notifications/notification.kinds';

const phoneTaken = () =>
  conflict('A driver with this mobile is already registered.', { phone: 'This mobile is already used by a driver.' });

async function assertUniqueDriverPhone(phone: unknown, exceptId?: string) {
  if (typeof phone !== 'string') return;
  const dup = await prisma.driver.findFirst({ where: { phone, NOT: exceptId ? { id: exceptId } : undefined } });
  if (dup) throw phoneTaken();
}

/** Two saves of the same mobile at once: both pass the check above, the unique index stops the second. */
const asPhoneClash = (e: unknown): never => {
  const dup = e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && String(e.meta?.target).includes('phone');
  throw dup ? phoneTaken() : e;
};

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

/** The driver as the API returns it (busy trip and who asked for a UPI change filled in). */
async function viewOf(d: Driver, carrierId: string, me: string) {
  const [busy, names] = await Promise.all([busyTrips(carrierId), userNames(carrierId)]);
  return driverView(d, busy.driver.get(d.id) ?? null, names, me, busy.leave.get(d.id)?.text ?? null);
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
  const logins = await loginStates(drivers.map((d) => d.id));
  return drivers.map((d) => ({
    ...driverView(d, busy.driver.get(d.id) ?? null, names, me, busy.leave.get(d.id)?.text ?? null),
    /** App login: NONE, INVITED (link not used yet), ACTIVE, or OFF. */
    login: logins.get(d.id) ?? 'NONE',
  }));
}

export async function createDriver(carrierId: string, me: string, data: Prisma.DriverUncheckedUpdateInput) {
  await assertUniqueDriverPhone(data.phone);
  await assertUniqueLicence(data.licenceNumber);
  // The driver and their app login (with its one-time link) are saved together.
  const { d, appLogin } = await prisma
    .$transaction(async (tx) => {
      const d = await tx.driver.create({ data: { ...(data as Prisma.DriverUncheckedCreateInput), carrierId } });
      const appLogin = await createDriverLogin(tx, carrierId, me, d);
      await audit(me, 'DRIVER_ADDED', { id: d.id, name: d.name, appLogin: appLogin.invitePath !== null }, {}, tx);
      return { d, appLogin };
    })
    .catch(asPhoneClash);
  const login = appLogin.invitePath ? ('INVITED' as const) : ('NONE' as const);
  return { driver: { ...(await viewOf(d, carrierId, me)), login }, appLogin };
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
  const phoneChanged = typeof data.phone === 'string' && data.phone !== existing.phone;
  const switchedOff = data.isActive === false && existing.isActive;
  const { d, appNotice } = await prisma
    .$transaction(async (tx) => {
      const d = await tx.driver.update({ where: { id: existing.id }, data });
      const appNotice = phoneChanged || switchedOff ? await cancelAppLink(tx, d.id, phoneChanged ? d.phone : null) : undefined;
      await audit(
        me,
        upiNote ? 'DRIVER_UPI_CHANGE_REQUESTED' : data.isActive === false ? 'DRIVER_DEACTIVATED' : 'DRIVER_UPDATED',
        {
          id: d.id,
          changes: Object.keys(data),
          linkStopped: appNotice?.linkStopped ?? false,
          ...(upiNote ? { from: existing.upiId, to: d.pendingUpiId } : {}),
        },
        {},
        tx,
      );
      return { d, appNotice };
    })
    .catch(asPhoneClash);
  return { driver: await viewOf(d, carrierId, me), ...(appNotice ? { appNotice } : {}) };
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
  await notifyDriver(d.id, { kind: NOTICE.DRIVER_UPI_DECIDED, title: shortTitle(`Your UPI ID ${d.pendingUpiId} was approved`) });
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
  await notifyDriver(d.id, { kind: NOTICE.DRIVER_UPI_DECIDED, title: shortTitle(`Your UPI ID change to ${d.pendingUpiId} was rejected`) });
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

/** The pay per delivered trip (rupees; null clears it). It is copied onto each trip's account at delivery. */
export async function setAllowance(carrierId: string, me: string, driverId: string, amount: number | null) {
  const d = await loadDriver(driverId, carrierId);
  const updated = await prisma.driver.update({
    where: { id: d.id },
    data: { tripAllowance: amount == null ? null : new Prisma.Decimal(amount) },
  });
  await audit(me, 'DRIVER_ALLOWANCE_SET', {
    id: d.id,
    from: d.tripAllowance == null ? null : Number(d.tripAllowance.toString()),
    to: amount,
  });
  return viewOf(updated, carrierId, me);
}
