/** Prisma's `contains`, `startsWith` and case-insensitive `equals` are LIKE patterns: this makes typed % _ \ literal. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
