import { prisma } from '../../../lib/prisma';
import { busyDuring, today } from './occupancy';

/** Trucks and drivers on a trip today, as Map<id, "SH-x until 21 Dec">. */
export async function busyTrips(carrierId: string) {
  return busyDuring(carrierId, today());
}

export async function driverNames(carrierId: string) {
  const ds = await prisma.driver.findMany({ where: { carrierId }, select: { id: true, name: true } });
  return new Map(ds.map((d) => [d.id, d.name]));
}

export async function userNames(companyId: string) {
  const us = await prisma.user.findMany({ where: { companyId }, select: { id: true, name: true } });
  return new Map(us.map((u) => [u.id, u.name]));
}
