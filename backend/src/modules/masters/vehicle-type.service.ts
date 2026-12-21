import type { NextFunction, Request, Response } from 'express';
import type { BodyType, TruckType } from '@prisma/client';
import { prisma } from '../../lib/prisma';

/**
 * Truck type and body type master data (tables TruckType and BodyType). Validators are synchronous, so the
 * names are kept in memory and reloaded before a request when they are more than a few seconds old: a row
 * added to the table is accepted everywhere without a code change or a restart. An inactive truck type (an
 * older one such as 14ft) is never offered for a new record, but a record that already holds it may keep it.
 */
const MAX_AGE_MS = 5_000;
let cache: { truckTypes: TruckType[]; bodyTypes: BodyType[]; at: number } = { truckTypes: [], bodyTypes: [], at: 0 };
let loading: Promise<void> | null = null;

async function load() {
  const [truckTypes, bodyTypes] = await Promise.all([
    prisma.truckType.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
    prisma.bodyType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }),
  ]);
  cache = { truckTypes, bodyTypes, at: Date.now() };
}

/** Reloads the lists if they are stale; concurrent callers share one load. */
export async function refreshVehicleMasters(force = false) {
  if (!force && Date.now() - cache.at < MAX_AGE_MS) return;
  loading ??= load().finally(() => (loading = null));
  await loading;
}

/** Express middleware: keeps the lists fresh for the request's validators. */
export function loadVehicleMasters(_req: Request, _res: Response, next: NextFunction) {
  refreshVehicleMasters().then(() => next(), next);
}

const activeTruckTypes = () => cache.truckTypes.filter((t) => t.isActive);

/** Active truck type names, in display order: the values a new record may hold. */
export const truckTypeNames = (): string[] => activeTruckTypes().map((t) => t.name);

/** Every truck type name, older inactive ones included: for reading files and matching stored values. */
export const allTruckTypeNames = (): string[] => cache.truckTypes.map((t) => t.name);

/** Truck types a form may submit: the active list, plus any older type the record already holds. */
export const truckOptions = (...keep: (string | null | undefined)[]): string[] => [
  ...truckTypeNames(),
  ...cache.truckTypes.filter((t) => !t.isActive && keep.includes(t.name)).map((t) => t.name),
];

/** Lane truck type meaning "every truck type": the lane's carriers are asked whatever truck a booking needs. */
export const ANY_TRUCK = 'ANY';

/** Active body type names, in display order. */
export const bodyTypeNames = (): string[] => cache.bodyTypes.map((b) => b.name);

const tonnes = (kg: number) => String(Math.round((kg / 1000) * 10) / 10);

/** "7 T" or "15–18 T"; null when no figure is recorded (the note, e.g. for ISO containers, is not shown). */
export function capacityText(t: Pick<TruckType, 'capacityMinKg' | 'capacityMaxKg'>) {
  const { capacityMinKg: min, capacityMaxKg: max } = t;
  if (min != null && max != null) return min === max ? `${tonnes(min)} T` : `${tonnes(min)}–${tonnes(max)} T`;
  if (min != null || max != null) return `${tonnes((min ?? max)!)} T`;
  return null;
}

/** GET /vehicle-types: both lists for dropdowns, read fresh from the tables. */
export async function listVehicleTypes() {
  await refreshVehicleMasters(true);
  return {
    truckTypes: activeTruckTypes().map((t) => ({
      id: t.id,
      name: t.name,
      label: t.label,
      capacityMinKg: t.capacityMinKg,
      capacityMaxKg: t.capacityMaxKg,
      capacityNote: t.capacityNote,
      capacity: capacityText(t),
    })),
    bodyTypes: cache.bodyTypes.map((b) => ({ id: b.id, name: b.name })),
  };
}
