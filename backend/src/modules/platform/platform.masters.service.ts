import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { refreshVehicleMasters } from '../masters/vehicle-type.service';
import { platformAudit } from './platform.audit';

/**
 * Central masters (docs/admin): the TruckType and BodyType tables every company reads. Truck types and body types are
 * stored by NAME in other tables (Lane, Truck, Trip...), so the name never changes once created; truck types can be
 * relabelled. Switching a type off keeps it readable on records that already hold it. A type that any record uses can
 * never be deleted. Deleting a type, or renaming a body type, also needs it switched off first, so nothing new picks it up
 * between the "is it used" check and the write. Every change is audited with a reason, in the same transaction.
 */
const countBy = async (rows: Promise<{ value: string | null; n: number }[]>) => new Map((await rows).filter((r) => r.value).map((r) => [r.value as string, r.n]));
const add = (into: Map<string, number>, from: Map<string, number>) => from.forEach((n, k) => into.set(k, (into.get(k) ?? 0) + n));
const tally = (rows: { truckType?: string | null; bodyType?: string | null; truckTypeOffered?: string | null; _count: { _all: number } }[], key: 'truckType' | 'bodyType' | 'truckTypeOffered') =>
  rows.map((r) => ({ value: r[key] ?? null, n: r._count._all }));

async function truckUse() {
  const g = { by: ['truckType' as const], _count: { _all: true as const } };
  const out = new Map<string, number>();
  const parts = await Promise.all([
    prisma.lane.groupBy(g),
    prisma.truck.groupBy(g),
    prisma.rateCardLine.groupBy(g),
    prisma.carrierRate.groupBy(g),
    prisma.capacityCommitment.groupBy(g),
    prisma.trip.groupBy(g),
  ]);
  for (const p of parts) add(out, await countBy(Promise.resolve(tally(p, 'truckType'))));
  add(out, await countBy(prisma.$queryRaw<{ value: string | null; n: number }[]>`SELECT "truckTypeOffered" AS value, count(*)::int AS n FROM "Quote" GROUP BY 1`));
  return out;
}
async function bodyUse() {
  const g = { by: ['bodyType' as const], _count: { _all: true as const } };
  const out = new Map<string, number>();
  for (const p of await Promise.all([prisma.capacityCommitment.groupBy(g), prisma.trip.groupBy(g)])) add(out, await countBy(Promise.resolve(tally(p, 'bodyType'))));
  return out;
}

export async function listMasters() {
  const [trucks, bodies, tu, bu] = await Promise.all([
    prisma.truckType.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    prisma.bodyType.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    truckUse(),
    bodyUse(),
  ]);
  return {
    source: 'database',
    truckTypes: trucks.map((t) => ({ id: t.id, name: t.name, label: t.label, capacityMinKg: t.capacityMinKg, capacityMaxKg: t.capacityMaxKg, capacityNote: t.capacityNote, sortOrder: t.sortOrder, isActive: t.isActive, inUse: tu.get(t.name) ?? 0 })),
    bodyTypes: bodies.map((b) => ({ id: b.id, name: b.name, sortOrder: b.sortOrder, isActive: b.isActive, inUse: bu.get(b.name) ?? 0 })),
  };
}

export interface TruckInput { name?: string; label?: string; capacityMinKg?: number | null; capacityMaxKg?: number | null; capacityNote?: string | null; sortOrder?: number; isActive?: boolean }
export interface BodyInput { name?: string; sortOrder?: number; isActive?: boolean }

const done = async (kind: 'truck' | 'body') => {
  await refreshVehicleMasters(true);
  const all = await listMasters();
  return kind === 'truck' ? { truckTypes: all.truckTypes } : { bodyTypes: all.bodyTypes };
};
const clash = (e: unknown) => (typeof e === 'object' && e && (e as { code?: string }).code === 'P2002' ? conflict('That name is already in the list.', { name: 'Already exists.' }) : e);

export async function createTruckType(staffId: string, input: TruckInput, reason: string) {
  try {
    await prisma.$transaction(async (tx) => {
      const t = await tx.truckType.create({
        data: { name: input.name!, label: input.label!, capacityMinKg: input.capacityMinKg ?? null, capacityMaxKg: input.capacityMaxKg ?? null, capacityNote: input.capacityNote ?? null, sortOrder: input.sortOrder ?? 500, isActive: true },
      });
      await platformAudit(staffId, 'MASTER_TRUCK_TYPE_ADDED', { reason, after: { name: t.name, label: t.label } }, tx);
    });
  } catch (e) {
    throw clash(e);
  }
  return done('truck');
}

export async function updateTruckType(staffId: string, id: string, input: TruckInput, reason: string) {
  const t = await prisma.truckType.findUnique({ where: { id } });
  if (!t) throw notFound('No such truck type.');
  const data: Record<string, unknown> = {};
  for (const k of ['label', 'capacityMinKg', 'capacityMaxKg', 'capacityNote', 'sortOrder', 'isActive'] as const) if (input[k] !== undefined) data[k] = input[k];
  if (!Object.keys(data).length) throw badRequest('Nothing to change.');
  await prisma.$transaction(async (tx) => {
    await tx.truckType.update({ where: { id }, data });
    await platformAudit(staffId, input.isActive === undefined ? 'MASTER_TRUCK_TYPE_EDITED' : input.isActive ? 'MASTER_TRUCK_TYPE_ACTIVATED' : 'MASTER_TRUCK_TYPE_DEACTIVATED', { reason, before: { name: t.name, label: t.label, isActive: t.isActive }, after: data }, tx);
  });
  return done('truck');
}

export async function deleteTruckType(staffId: string, id: string, reason: string) {
  const t = await prisma.truckType.findUnique({ where: { id } });
  if (!t) throw notFound('No such truck type.');
  const used = (await truckUse()).get(t.name) ?? 0;
  if (used) throw conflict(`${t.label} is used on ${used} record${used === 1 ? '' : 's'}, so it cannot be deleted. ${t.isActive ? 'Switch it off instead.' : 'Leave it switched off.'}`);
  const stillOn = conflict(`${t.label} is still switched on. Switch it off first, then delete it.`);
  if (t.isActive) throw stillOn;
  await prisma.$transaction(async (tx) => {
    const n = await tx.truckType.deleteMany({ where: { id, isActive: false } });
    if (n.count !== 1) throw stillOn;
    await platformAudit(staffId, 'MASTER_TRUCK_TYPE_DELETED', { reason, before: { name: t.name, label: t.label } }, tx);
  });
  return done('truck');
}

export async function createBodyType(staffId: string, input: BodyInput, reason: string) {
  try {
    await prisma.$transaction(async (tx) => {
      const b = await tx.bodyType.create({ data: { name: input.name!, sortOrder: input.sortOrder ?? 500, isActive: true } });
      await platformAudit(staffId, 'MASTER_BODY_TYPE_ADDED', { reason, after: { name: b.name } }, tx);
    });
  } catch (e) {
    throw clash(e);
  }
  return done('body');
}

/** A body type's name is what other records store, so it can be renamed only while switched off and unused. */
export async function updateBodyType(staffId: string, id: string, input: BodyInput, reason: string) {
  const b = await prisma.bodyType.findUnique({ where: { id } });
  if (!b) throw notFound('No such body type.');
  const data: Record<string, unknown> = {};
  if (input.name !== undefined && input.name !== b.name) {
    const used = (await bodyUse()).get(b.name) ?? 0;
    if (used) throw conflict(`${b.name} is used on ${used} record${used === 1 ? '' : 's'}, so it cannot be renamed. Add a new one and switch this one off.`);
    if (b.isActive) throw conflict(`${b.name} is still switched on. Switch it off first, then rename it.`);
    data.name = input.name;
  }
  if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder;
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (!Object.keys(data).length) throw badRequest('Nothing to change.');
  try {
    await prisma.$transaction(async (tx) => {
      // A rename writes only while the type is still switched off.
      const n = await tx.bodyType.updateMany({ where: { id, ...(data.name ? { isActive: false } : {}) }, data });
      if (n.count !== 1) throw conflict(`${b.name} has just been changed. Refresh the list and try again.`);
      await platformAudit(staffId, data.name ? 'MASTER_BODY_TYPE_RENAMED' : input.isActive === undefined ? 'MASTER_BODY_TYPE_EDITED' : input.isActive ? 'MASTER_BODY_TYPE_ACTIVATED' : 'MASTER_BODY_TYPE_DEACTIVATED', { reason, before: { name: b.name, isActive: b.isActive }, after: data }, tx);
    });
  } catch (e) {
    throw clash(e);
  }
  return done('body');
}

export async function deleteBodyType(staffId: string, id: string, reason: string) {
  const b = await prisma.bodyType.findUnique({ where: { id } });
  if (!b) throw notFound('No such body type.');
  const used = (await bodyUse()).get(b.name) ?? 0;
  if (used) throw conflict(`${b.name} is used on ${used} record${used === 1 ? '' : 's'}, so it cannot be deleted. ${b.isActive ? 'Switch it off instead.' : 'Leave it switched off.'}`);
  const stillOn = conflict(`${b.name} is still switched on. Switch it off first, then delete it.`);
  if (b.isActive) throw stillOn;
  await prisma.$transaction(async (tx) => {
    const n = await tx.bodyType.deleteMany({ where: { id, isActive: false } });
    if (n.count !== 1) throw stillOn;
    await platformAudit(staffId, 'MASTER_BODY_TYPE_DELETED', { reason, before: { name: b.name } }, tx);
  });
  return done('body');
}
