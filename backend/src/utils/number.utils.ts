/** Prisma Decimal (or anything with toString) to a JS number; null stays null. */
export const toNumber = (d: { toString(): string } | null | undefined) => (d == null ? null : Number(d.toString()));
