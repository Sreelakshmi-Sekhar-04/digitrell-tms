import type { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { type readTripFile, saveTripFile } from '../../documents/trip-file.service';
import type { After } from '../../trips/trip.tx';

/**
 * Optional remarks, place and photo on a trip milestone (reached pickup, loaded, location, reached drop, delivered,
 * and the driver's acknowledge / loading steps). They are stored in the data of the milestone's audit row; the photo
 * is a FileUpload (ownerType TRIP_FILE, ownerId = trip id, docKey `EVENT:<type>`).
 */
export type EventExtras = {
  remarks?: string | null;
  photo?: NonNullable<ReturnType<typeof readTripFile>>;
};

export const hasExtras = (x?: EventExtras) => !!x && (!!x.remarks || !!x.photo);

/** Adds the extras to the newest audit row of `action` for the trip (the one just written). */
export async function annotateEvent(
  tripId: string,
  carrierId: string,
  byId: string,
  action: string,
  type: string,
  place: string | null,
  x: EventExtras | undefined,
) {
  if (!x || (!x.remarks && !x.photo && !place)) return;
  const row = await prisma.auditLog.findFirst({ where: { tripId, action }, orderBy: { createdAt: 'desc' } });
  if (!row) return;
  const photo = x.photo ? await saveTripFile(tripId, carrierId, byId, 'EVENT', type, x.photo) : null;
  const data = {
    ...((row.data ?? {}) as Prisma.JsonObject),
    ...(place ? { place } : {}),
    ...(x.remarks ? { remarks: x.remarks } : {}),
    ...(photo ? { photoFileId: photo.id, photoName: photo.fileName } : {}),
  };
  await prisma.auditLog.update({ where: { id: row.id }, data: { data } });
}

/** Runs `after` (the shared audits and notices), then records the extras on the milestone row. */
export const withExtras =
  (
    after: After,
    tripId: string,
    carrierId: string,
    byId: string,
    action: string,
    type: string,
    place: string | null,
    x?: EventExtras,
  ): After =>
  async (meta) => {
    await after(meta);
    await annotateEvent(tripId, carrierId, byId, action, type, place, x);
  };
