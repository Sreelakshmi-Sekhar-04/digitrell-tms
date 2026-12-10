/**
 * Truck type and body type master data, and an idempotent seed for it.
 *
 *   npm run seed:masters      (also run by npm run seed)
 *
 * Safe to run any number of times: a missing row is added; an existing row (same name) keeps every value
 * someone set, and only its empty capacity or note is filled in. Nothing is deleted or renamed. The
 * migration 20261206090000_vehicle_masters inserts the same rows, so a database that only runs
 * `prisma migrate deploy` has them too.
 *
 * Truck type `name` is the value already stored in the truckType columns (lanes, trucks, rate cards, trips),
 * so the short names ("19ft", "32ft MXL", "22ft container") stay as they are and get a friendly `label` instead.
 * The older types (14ft, 17ft, 20ft SXL, 22ft, 24ft) are inactive: existing records keep them, new ones cannot
 * pick them (see migration 20261210090000_truck_type_names).
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

export interface TruckTypeSeed {
  id: string;
  name: string;
  label: string;
  capacityMinKg: number | null;
  capacityMaxKg: number | null;
  capacityNote: string | null;
  sortOrder: number;
  isActive: boolean;
}

const t = (
  id: string,
  name: string,
  label: string,
  min: number | null,
  max: number | null,
  sortOrder: number,
  capacityNote: string | null = null,
  isActive = true,
): TruckTypeSeed => ({ id, name, label, capacityMinKg: min, capacityMaxKg: max, capacityNote, sortOrder, isActive });

/** An older type: kept so existing records still read and save, never offered for new ones. */
const old = (id: string, name: string, label: string, sortOrder: number) => t(id, name, label, null, null, sortOrder, null, false);

const CONFIGURED = 'Based on configuration';

export const TRUCK_TYPE_SEED: TruckTypeSeed[] = [
  old('tt_14ft', '14ft', '14 ft', 10),
  old('tt_17ft', '17ft', '17 ft', 20),
  t('tt_19ft', '19ft', '19 ft (Eicher)', 7000, 7000, 30),
  old('tt_20ft_sxl', '20ft SXL', '20 ft SXL', 40),
  old('tt_22ft', '22ft', '22 ft', 50),
  t('tt_22ft_container', '22ft container', '22 ft Container', 10000, 10000, 55),
  old('tt_24ft', '24ft', '24 ft', 60),
  t('tt_32ft_sxl', '32ft SXL', '32 ft SXL', 7000, 9000, 70),
  t('tt_32ft_mxl', '32ft MXL', '32 ft MXL', 15000, 18000, 80),
  t('tt_12_wheel_open', '12-wheel open', '12-Wheel Open', 25000, 25000, 90),
  t('tt_40ft_trailer', '40ft trailer', '40 ft Trailer', 25000, 32000, 100),
  t('tt_20ft_iso', '20ft ISO container', '20 ft ISO Container (EXIM)', null, null, 110, CONFIGURED),
  t('tt_40ft_iso', '40ft ISO container', '40 ft ISO Container (EXIM)', null, null, 120, CONFIGURED),
];

export const BODY_TYPE_SEED = [
  'Open',
  'Closed Body',
  'Container',
  'Box Body',
  'Reefer',
  'Flatbed',
  'Platform',
  'Trailer',
  'Tipper',
  'Tanker',
].map((name, i) => ({ id: `bt_${name.toLowerCase().replace(/\s+/g, '_')}`, name, sortOrder: (i + 1) * 10 }));

/** Adds missing truck and body types; fills only empty fields of existing ones. Returns what it added. */
export async function seedVehicleMasters(prisma: PrismaClient) {
  let truckTypesAdded = 0;
  let bodyTypesAdded = 0;
  for (const row of TRUCK_TYPE_SEED) {
    const existing = await prisma.truckType.findUnique({ where: { name: row.name } });
    if (!existing) {
      // An id taken by a row someone renamed is left alone: let the database pick one.
      const idFree = !(await prisma.truckType.findUnique({ where: { id: row.id } }));
      await prisma.truckType.create({ data: { ...row, id: idFree ? row.id : undefined } });
      truckTypesAdded++;
      continue;
    }
    const fill: Partial<TruckTypeSeed> = {};
    if (existing.capacityMinKg == null && existing.capacityMaxKg == null && row.capacityMinKg != null) {
      fill.capacityMinKg = row.capacityMinKg;
      fill.capacityMaxKg = row.capacityMaxKg;
    }
    if (existing.capacityNote == null && row.capacityNote) fill.capacityNote = row.capacityNote;
    if (Object.keys(fill).length) await prisma.truckType.update({ where: { id: existing.id }, data: fill });
  }
  for (const row of BODY_TYPE_SEED) {
    if (await prisma.bodyType.findUnique({ where: { name: row.name } })) continue;
    const idFree = !(await prisma.bodyType.findUnique({ where: { id: row.id } }));
    await prisma.bodyType.create({ data: { ...row, id: idFree ? row.id : undefined } });
    bodyTypesAdded++;
  }
  return { truckTypesAdded, bodyTypesAdded };
}

if (require.main === module) {
  const prisma = new PrismaClient();
  seedVehicleMasters(prisma)
    .then((r) => console.log(`Master data: ${r.truckTypesAdded} truck types and ${r.bodyTypesAdded} body types added.`))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
