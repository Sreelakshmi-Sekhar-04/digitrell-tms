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

// ---------- truck recommendation (assistant) ----------

/** Special handling a commodity can need. Only the flags change the choice; no capacity or limit is invented. */
export interface HandlingFlags {
  refrigerated?: boolean;
  hazardous?: boolean;
  oversized?: boolean;
  /** Per-package dimensions, when known. The master data holds no dimension limits, so they are only recorded. */
  dimensions?: { length: number; width: number; height: number; unit: string };
}

export interface TruckOption {
  name: string;
  label: string;
  capacity: string | null;
}

export type TruckRecommendation =
  | { suitable: true; primary: TruckOption; alternatives: TruckOption[]; fits: TruckOption[]; bodyType: string | null; reason: string }
  | { suitable: false; reason: string };

const option = (t: TruckType): TruckOption => ({ name: t.name, label: t.label, capacity: capacityText(t) });
const firstBody = (...patterns: RegExp[]) => {
  for (const p of patterns) {
    const hit = cache.bodyTypes.find((b) => p.test(b.name));
    if (hit) return hit.name;
  }
  return null;
};

/**
 * The smallest ACTIVE truck types whose recorded maximum capacity covers the weight, smallest first (up to 3),
 * and the body type the cargo needs, using only the TruckType and BodyType tables. A type with no capacity figure
 * (ISO containers: "Based on configuration") is never picked. Nothing fits: { suitable: false }.
 * Call refreshVehicleMasters() first when the cache may be cold.
 */
export function recommendTruck(weightKg: number, flags: HandlingFlags = {}): TruckRecommendation {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return { suitable: false, reason: 'The weight is missing or not a positive number.' };
  const sized = activeTruckTypes().filter((t) => t.capacityMaxKg != null);
  let fit = sized.filter((t) => t.capacityMaxKg! >= weightKg);
  // Oversized cargo goes on open or trailer bodies when the master data has such a truck; otherwise the size rule alone applies.
  if (flags.oversized) {
    const open = fit.filter((t) => /open|trailer|flat/i.test(t.name));
    if (open.length) fit = open;
  }
  fit.sort((a, b) => a.capacityMaxKg! - b.capacityMaxKg! || a.sortOrder - b.sortOrder);
  const kgText = `${tonnes(weightKg)} T`;
  if (!fit.length) {
    const biggest = sized.reduce<TruckType | null>((m, t) => (!m || t.capacityMaxKg! > m.capacityMaxKg! ? t : m), null);
    return {
      suitable: false,
      reason: biggest
        ? `The biggest truck I have is a ${biggest.label}, at up to ${capacityText(biggest)}.`
        : 'No active truck type has a recorded capacity.',
    };
  }
  const bodyType = flags.refrigerated
    ? firstBody(/reefer|refrigerat/i)
    : flags.oversized
      ? firstBody(/^flatbed$/i, /^platform$/i, /^trailer$/i, /^open$/i)
      : null;
  const [primary, ...rest] = fit;
  const parts = [`smallest active truck that carries ${kgText} (${capacityText(primary)})`];
  if (flags.refrigerated) parts.push(bodyType ? `${bodyType} body for temperature control` : 'needs temperature control but no reefer body type is set up');
  if (flags.oversized) parts.push(bodyType ? `${bodyType} body for oversized cargo` : 'oversized: check dimensions with the carrier');
  if (flags.hazardous) parts.push('hazardous: the carrier must be allowed to carry it');
  return {
    suitable: true,
    primary: option(primary),
    alternatives: rest.slice(0, 2).map(option),
    // Every fitting truck in size order (for finding one with carriers); alternatives is the short list to show.
    fits: fit.map(option),
    bodyType,
    reason: parts.join('; '),
  };
}

/** Does the named truck type carry this weight? ok:false with a plain warning when the recorded capacity is lower; ok:true with a note when no figure exists. */
export function checkTruckFit(truckName: string, weightKg: number): { ok: boolean; warning?: string } {
  const t = activeTruckTypes().find((x) => x.name === truckName);
  if (!t) return { ok: false, warning: `${truckName} is not an active truck type.` };
  if (t.capacityMaxKg == null)
    return { ok: true, warning: `${t.label} has no fixed capacity on record (${t.capacityNote ?? 'varies'}), so ${tonnes(weightKg)} T could not be checked.` };
  if (weightKg > t.capacityMaxKg)
    return { ok: false, warning: `${t.label} is recorded at up to ${capacityText(t)}, below ${tonnes(weightKg)} T.` };
  return { ok: true };
}

/** What the commodity name suggests (a prompt for one follow-up question, never a decision). */
export function inferHandling(commodity: string): Required<Pick<HandlingFlags, 'refrigerated' | 'hazardous' | 'oversized'>> {
  return {
    refrigerated: /frozen|refrigerat|cold chain|chilled|ice ?cream|dairy|vaccine|perishable|fresh (fish|meat|produce)|reefer/i.test(commodity),
    hazardous: /hazard|chemical|explosive|flammable|corrosive|\bacid\b|petrol|diesel|\blpg\b|gas cylinder|pesticide|firework/i.test(commodity),
    oversized: /oversize|over[- ]?dimension|\bodc\b|transformer|turbine|girder|boiler/i.test(commodity),
  };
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
