import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { storage } from '../../lib/storage';
import { badRequest, notFound } from '../../errors/http-error';
import { FILE_OWNER_DRIVER } from '../../constants/carrier.constants';
import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import { notifyCarrier, shortTitle } from '../notifications/notification.service';
import { NOTICE } from '../notifications/notification.kinds';
import type { DriverCtx } from './driver.service';
import { licenceState } from './driver.mapper';
import { saveFile } from './driver-file.service';

/** The driver's own details. A UPI change is a request the carrier approves (maker-checker); it never takes effect by itself. */

async function load(d: DriverCtx) {
  const driver = await prisma.driver.findFirst({ where: { id: d.driverId, carrierId: d.carrierId } });
  if (!driver) throw notFound('Your driver record was not found.');
  return driver;
}

export async function profile(d: DriverCtx) {
  const [driver, company, photo] = await Promise.all([
    load(d),
    prisma.company.findUnique({ where: { id: d.carrierId }, select: { name: true } }),
    prisma.fileUpload.findFirst({
      where: { companyId: d.carrierId, ownerType: FILE_OWNER_DRIVER, ownerId: d.driverId, docKey: 'licence', replacedAt: null },
      select: { createdAt: true },
    }),
  ]);
  return {
    name: driver.name,
    phone: driver.phone,
    carrierName: company?.name ?? null,
    language: driver.language,
    licence: {
      number: driver.licenceNumber,
      class: driver.licenceClass,
      expiry: isoDate(driver.licenceExpiry),
      ...licenceState(driver.licenceExpiry),
      hasPhoto: !!photo,
      photoUploadedAt: photo?.createdAt ?? null,
    },
    upi: {
      id: driver.upiId,
      verified: !!driver.upiId && !!driver.upiVerifiedAt,
      pendingId: driver.pendingUpiId,
    },
    tripAllowance: toNumber(driver.tripAllowance),
  };
}

/** Ask to change the UPI ID. The carrier approves it; until then the old ID stays in use. */
export async function requestUpi(d: DriverCtx, upiId: string) {
  const driver = await load(d);
  if (upiId === driver.upiId) throw badRequest('That is already your UPI ID.', { upiId: 'That is already your UPI ID.' });
  await prisma.driver.update({ where: { id: driver.id }, data: { pendingUpiId: upiId, pendingUpiById: d.actorId } });
  await audit(d.actorId, 'DRIVER_UPI_CHANGE_REQUESTED_BY_DRIVER', { id: driver.id, from: driver.upiId, to: upiId });
  await notifyCarrier(d.carrierId, {
    kind: NOTICE.DRIVER_UPI_REQUESTED,
    title: shortTitle(`${driver.name.split(/\s+/)[0]} asks to change UPI to ${upiId}`),
  });
  return { pendingId: upiId };
}

/** The driver's licence photo; the previous one is kept on record, marked replaced. */
export async function uploadLicence(d: DriverCtx, file: Express.Multer.File, ext: string) {
  const driver = await load(d);
  const key = await storage.save(file.buffer, ext);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.fileUpload.updateMany({
        where: { companyId: d.carrierId, ownerType: FILE_OWNER_DRIVER, ownerId: driver.id, docKey: 'licence', replacedAt: null },
        data: { replacedAt: new Date() },
      });
      await saveFile(tx, { carrierId: d.carrierId, userId: d.actorId, ownerType: FILE_OWNER_DRIVER, ownerId: driver.id, docKey: 'licence', file, key });
      await audit(d.actorId, 'DRIVER_LICENCE_PHOTO_UPLOADED', { id: driver.id }, {}, tx);
    });
  } catch (e) {
    await storage.delete(key);
    throw e;
  }
  return { ok: true };
}
