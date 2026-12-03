import { prisma } from '../../lib/prisma';

/** The signed-in carrier company as shown in the app header. */
export const companySummary = (companyId: string) =>
  prisma.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { id: true, name: true, phone: true, status: true },
  });
