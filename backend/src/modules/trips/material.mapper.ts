import { Prisma } from '@prisma/client';
import { toNumber } from '../../utils/number.utils';

/** One cargo line as read from a booking (dimensions all set or all null). */
export interface MaterialInput {
  name: string;
  packageQty: number;
  packageUnit: string;
  length: number | null;
  width: number | null;
  height: number | null;
  dimUnit: string | null;
}

/** "Biscuits, Cooking oil": what Trip.material holds. */
export const materialSummary = (list: { name: string }[]) => list.map((m) => m.name).join(', ');

/** Nested-create rows for a new trip, numbered from 1 in the order given. */
export const toMaterialCreates = (list: MaterialInput[]): Prisma.TripMaterialCreateWithoutTripInput[] =>
  list.map((m, i) => ({ ...m, position: i + 1 }));

/** Rows for TripMaterial.createMany on an existing trip. */
export const toMaterialRows = (tripId: string, list: MaterialInput[]): Prisma.TripMaterialCreateManyInput[] =>
  toMaterialCreates(list).map((m) => ({ ...m, tripId }));

type MaterialRow = {
  name: string;
  packageQty: number;
  packageUnit: string;
  length: Prisma.Decimal | number | null;
  width: Prisma.Decimal | number | null;
  height: Prisma.Decimal | number | null;
  dimUnit: string | null;
};

/** The API shape of one cargo line: no ids, dimensions only when given. */
export const toMaterialDto = (m: MaterialRow) => ({
  name: m.name,
  packageQty: m.packageQty,
  packageUnit: m.packageUnit,
  dimensions:
    m.dimUnit && m.length != null && m.width != null && m.height != null
      ? { length: toNumber(m.length)!, width: toNumber(m.width)!, height: toNumber(m.height)!, unit: m.dimUnit }
      : null,
});

/** Materials in position order (the database order is not guaranteed unless the query sorts). */
export const toMaterialDtos = (list: (MaterialRow & { position?: number })[] | undefined) =>
  [...(list ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)).map(toMaterialDto);

/** Same cargo, ignoring ids and timestamps: used by the edit lock to see whether anything changed. */
export const sameMaterials = (a: MaterialInput[], b: MaterialInput[]) =>
  a.length === b.length &&
  a.every(
    (m, i) =>
      JSON.stringify([m.name, m.packageQty, m.packageUnit, m.length, m.width, m.height, m.dimUnit]) ===
      JSON.stringify([
        b[i].name,
        b[i].packageQty,
        b[i].packageUnit,
        b[i].length,
        b[i].width,
        b[i].height,
        b[i].dimUnit,
      ]),
  );

/** A stored row as a MaterialInput. */
export const fromRow = (m: MaterialRow): MaterialInput => ({
  name: m.name,
  packageQty: m.packageQty,
  packageUnit: m.packageUnit,
  length: toNumber(m.length),
  width: toNumber(m.width),
  height: toNumber(m.height),
  dimUnit: m.dimUnit,
});
