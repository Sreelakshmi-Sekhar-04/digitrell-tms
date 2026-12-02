import { prisma } from '../../../lib/prisma';
import { BUSY } from './fleet.constants';

/** Trucks and drivers currently on a trip, as Map<id, trip number>. */
export async function busyTrips(carrierId: string) {
  const trips = await prisma.trip.findMany({
    where: { carrierId, status: { in: [...BUSY] } },
    select: { number: true, truckId: true, driverId: true },
  });
  return {
    truck: new Map(trips.filter((t) => t.truckId).map((t) => [t.truckId!, t.number])),
    driver: new Map(trips.filter((t) => t.driverId).map((t) => [t.driverId!, t.number])),
  };
}

export async function driverNames(carrierId: string) {
  const ds = await prisma.driver.findMany({ where: { carrierId }, select: { id: true, name: true } });
  return new Map(ds.map((d) => [d.id, d.name]));
}

export async function userNames(companyId: string) {
  const us = await prisma.user.findMany({ where: { companyId }, select: { id: true, name: true } });
  return new Map(us.map((u) => [u.id, u.name]));
}
