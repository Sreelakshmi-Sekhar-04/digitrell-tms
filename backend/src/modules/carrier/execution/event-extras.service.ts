import type { Prisma } from '@prisma/client';
import { audit } from '../../../lib/audit';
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

/**
 * Records the extras as their own audit row (EVENT_NOTE) pointing at the milestone row just written. The audit log
 * stays append-only: the milestone row itself is never changed.
 */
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
  const row = await prisma.auditLog.findFirst({
    where: { tripId, action, actor: byId },
    orderBy: { createdAt: 'desc' },
  });
  if (!row) return;
  const photo = x.photo ? await saveTripFile(tripId, carrierId, byId, 'EVENT', type, x.photo) : null;
  await audit(
    byId,
    'EVENT_NOTE',
    {
      forAuditId: row.id,
      forAction: action,
      ...(place ? { place } : {}),
      ...(x.remarks ? { remarks: x.remarks } : {}),
      ...(photo ? { photoFileId: photo.id, photoName: photo.fileName } : {}),
    },
    { tripId },
  );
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

/**
 * Folds EVENT_NOTE rows into the milestone rows they point at (remarks, place, photo merged into `data`) and drops
 * the notes themselves. Pass rows that include the EVENT_NOTE rows of the trip.
 */
export function foldEventNotes<T extends { id: string; action: string; data: Prisma.JsonValue | null }>(
  rows: T[],
): T[] {
  const notes = new Map<string, Record<string, unknown>>();
  for (const r of rows) {
    const d = (r.data ?? {}) as Record<string, unknown>;
    if (r.action === 'EVENT_NOTE' && typeof d.forAuditId === 'string') notes.set(d.forAuditId, d);
  }
  return rows
    .filter((r) => r.action !== 'EVENT_NOTE')
    .map((r) => {
      const n = notes.get(r.id);
      if (!n) return r;
      const { forAuditId: _a, forAction: _b, ...extra } = n;
      return { ...r, data: { ...((r.data ?? {}) as Record<string, unknown>), ...extra } as Prisma.JsonValue };
    });
}
