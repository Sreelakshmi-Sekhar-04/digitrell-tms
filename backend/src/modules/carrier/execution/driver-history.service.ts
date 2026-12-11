import { prisma } from '../../../lib/prisma';
import type { Db } from '../../trips/trip.tx';

/**
 * Who drove a trip and when (DriverAssignment). The trip row keeps only the current driver; every change
 * closes the open row and opens a new one, so past assignments are never lost.
 */

export type EndReason = 'REASSIGNED' | 'SWAPPED' | 'CANCELLED';

/** Records `driverId` as the trip's driver. Does nothing when that driver already holds the open row. */
export async function recordDriverAssignment(
  db: Db,
  tripId: string,
  driverId: string,
  truckNumber: string | null,
  byId: string,
  reason: Exclude<EndReason, 'CANCELLED'> = 'REASSIGNED',
): Promise<{ previousDriverId: string | null; changed: boolean }> {
  const open = await db.driverAssignment.findFirst({
    where: { tripId, endedAt: null },
    orderBy: { assignedAt: 'desc' },
  });
  if (open && open.driverId === driverId) {
    if (open.truckNumber !== truckNumber)
      await db.driverAssignment.update({ where: { id: open.id }, data: { truckNumber } });
    return { previousDriverId: null, changed: false };
  }
  if (open)
    await db.driverAssignment.update({ where: { id: open.id }, data: { endedAt: new Date(), endReason: reason } });
  await db.driverAssignment.create({ data: { tripId, driverId, truckNumber, assignedById: byId } });
  return { previousDriverId: open?.driverId ?? null, changed: true };
}

/** Closes the open assignment (trip cancelled). */
export async function endDriverAssignment(db: Db, tripId: string, reason: EndReason) {
  await db.driverAssignment.updateMany({
    where: { tripId, endedAt: null },
    data: { endedAt: new Date(), endReason: reason },
  });
}

/** The assignment history of one trip, newest first, with driver names. */
export async function driverHistory(tripId: string) {
  const rows = await prisma.driverAssignment.findMany({
    where: { tripId },
    include: { driver: { select: { name: true } } },
    orderBy: { assignedAt: 'desc' },
  });
  const byIds = [...new Set(rows.map((r) => r.assignedById))];
  const names = new Map(
    (await prisma.user.findMany({ where: { id: { in: byIds } }, select: { id: true, name: true } })).map((u) => [
      u.id,
      u.name,
    ]),
  );
  return rows.map((r) => ({
    driverName: r.driver.name,
    truckNumber: r.truckNumber,
    assignedAt: r.assignedAt,
    assignedBy: names.get(r.assignedById) ?? (r.assignedById === 'system' ? 'System' : 'Carrier'),
    acknowledgedAt: r.acknowledgedAt,
    endedAt: r.endedAt,
    endReason: r.endReason,
    current: !r.endedAt,
  }));
}
