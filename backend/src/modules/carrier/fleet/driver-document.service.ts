import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { storage } from '../../../lib/storage';
import { HttpError, notFound } from '../../../errors/http-error';
import { FILE_TYPES } from './fleet.constants';
import { loadDriver } from './driver.service';

/** Optional licence file of a driver: FileUpload ownerType DRIVER, docKey 'licence' (same pattern as truck papers). */
const OWNER = 'DRIVER';
const KEY = 'licence';

const liveFile = (driverId: string) =>
  prisma.fileUpload.findFirst({
    where: { ownerType: OWNER, ownerId: driverId, docKey: KEY, replacedAt: null },
    orderBy: { createdAt: 'desc' },
  });

/** Latest live licence file per driver: Map<driverId, file>. */
export async function liveLicenceFiles(driverIds: string[]) {
  const rows = driverIds.length
    ? await prisma.fileUpload.findMany({
        where: { ownerType: OWNER, ownerId: { in: driverIds }, docKey: KEY, replacedAt: null },
        orderBy: { createdAt: 'asc' },
      })
    : [];
  return new Map(rows.map((r) => [r.ownerId, { fileName: r.fileName, uploadedAt: r.createdAt.toISOString() }]));
}

export async function uploadLicence(
  companyId: string,
  userId: string,
  driverId: string,
  file: Express.Multer.File | undefined,
) {
  const driver = await loadDriver(driverId, companyId);
  if (!file) throw new HttpError(400, 'NO_FILE', 'Choose a photo or PDF to upload.');
  const ext = FILE_TYPES[file.mimetype];
  if (!ext) throw new HttpError(400, 'FILE_TYPE', 'Upload a JPG, PNG, WebP or PDF file.');
  const key = await storage.save(file.buffer, ext);
  const created = await prisma.$transaction(async (tx) => {
    await tx.fileUpload.updateMany({
      where: { ownerType: OWNER, ownerId: driver.id, docKey: KEY, replacedAt: null },
      data: { replacedAt: new Date() },
    });
    return tx.fileUpload.create({
      data: {
        companyId,
        ownerType: OWNER,
        ownerId: driver.id,
        docKey: KEY,
        fileName: file.originalname.slice(0, 120),
        mimeType: file.mimetype,
        size: file.size,
        storageKey: key,
        uploadedById: userId,
      },
    });
  });
  await audit(userId, 'DRIVER_LICENCE_UPLOADED', { driverId: driver.id, fileId: created.id });
  return { fileName: created.fileName, uploadedAt: created.createdAt.toISOString() };
}

export async function readLicenceFile(companyId: string, driverId: string) {
  const driver = await loadDriver(driverId, companyId);
  const f = await liveFile(driver.id);
  if (!f) throw notFound('No licence file has been uploaded.');
  const data = await storage.read(f.storageKey).catch(() => null);
  if (!data) throw notFound('The file could not be found. Please upload it again.');
  return { data, mimeType: f.mimeType, fileName: f.fileName };
}

export async function removeLicence(companyId: string, userId: string, driverId: string) {
  const driver = await loadDriver(driverId, companyId);
  const f = await liveFile(driver.id);
  if (!f) throw notFound('No licence file has been uploaded.');
  await prisma.fileUpload.update({ where: { id: f.id }, data: { replacedAt: new Date() } });
  await audit(userId, 'DRIVER_LICENCE_REMOVED', { driverId: driver.id, fileId: f.id });
}
