import { Prisma, type Truck } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { badRequest, conflict, notFound } from '../../../errors/http-error';
import { formatTruckNumber, truckNumberVariants } from '../../../utils/carrier.utils';
import { liveTruckFiles } from './document.service';
import { TRUCK_STATUS_ORDER } from './fleet.constants';
import { truckView } from './fleet.mapper';
import { busyTrips, driverNames } from './fleet.service';

async function assertUniqueTruck(number: unknown, exceptId?: string) {
  if (typeof number !== 'string') return;
  const dup = await prisma.truck.findFirst({ where: { number: { in: truckNumberVariants(number) }, NOT: exceptId ? { id: exceptId } : undefined } });
  if (dup)
    throw conflict(`${formatTruckNumber(number)} is already registered.`, {
      number: 'This truck is already added. Edit it instead.',
    });
}

/** True when the id is one of this carrier's active drivers. */
export async function isActiveDriver(carrierId: string, id: string) {
  return !!(await prisma.driver.findFirst({ where: { id, carrierId, isActive: true } }));
}

export async function loadTruck(id: string, carrierId: string) {
  const existing = await prisma.truck.findFirst({ where: { id, carrierId } });
  if (!existing) throw notFound('That truck no longer exists.');
  return existing;
}

export async function listTrucks(carrierId: string, includeInactive: boolean) {
  const [trucks, busy, names] = await Promise.all([
    prisma.truck.findMany({
      where: { carrierId, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: [{ isActive: 'desc' }, { number: 'asc' }],
    }),
    busyTrips(carrierId),
    driverNames(carrierId),
  ]);
  const files = await liveTruckFiles(trucks.map((t) => t.id));
  const list = trucks.map((t) => truckView(t, busy.truck.get(t.id) ?? null, names, files.get(t.id)));
  list.sort((a, b) => TRUCK_STATUS_ORDER[a.status] - TRUCK_STATUS_ORDER[b.status] || a.number.localeCompare(b.number));
  return {
    trucks: list,
    counts: {
      total: list.filter((t) => t.isActive).length,
      ready: list.filter((t) => t.status === 'READY' || t.status === 'EXPIRING').length,
    },
  };
}

export async function createTruck(carrierId: string, userId: string, data: Prisma.TruckUncheckedUpdateInput) {
  await assertUniqueTruck(data.number);
  const t = await prisma.truck.create({ data: { ...(data as Prisma.TruckUncheckedCreateInput), carrierId } });
  await audit(userId, 'TRUCK_ADDED', { id: t.id, number: t.number });
  return truckView(t, null, await driverNames(carrierId), (await liveTruckFiles([t.id])).get(t.id));
}

export async function updateTruck(
  carrierId: string,
  userId: string,
  existing: Truck,
  data: Prisma.TruckUncheckedUpdateInput,
) {
  await assertUniqueTruck(data.number, existing.id);
  const busy = await busyTrips(carrierId);
  if (data.isActive === false && busy.truck.has(existing.id)) {
    throw badRequest(`This truck is on ${busy.truck.get(existing.id)}. Deactivate it after the shipment.`);
  }
  const t = await prisma.truck.update({ where: { id: existing.id }, data });
  await audit(userId, data.isActive === false ? 'TRUCK_DEACTIVATED' : 'TRUCK_UPDATED', {
    id: t.id,
    changes: Object.keys(data),
    before: Object.fromEntries(Object.keys(data).map((k) => [k, String(existing[k as keyof Truck] ?? '')])),
  });
  return truckView(
    t,
    busy.truck.get(t.id) ?? null,
    await driverNames(carrierId),
    (await liveTruckFiles([t.id])).get(t.id),
  );
}
