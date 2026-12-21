import type { Prisma } from '@prisma/client';

export const laneInclude = {
  carriers: {
    include: { carrier: { select: { id: true, name: true, status: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
};
export type LaneRow = Prisma.LaneGetPayload<{ include: typeof laneInclude }>;

export const toLaneView = (l: LaneRow) => ({
  id: l.id,
  origin: l.origin,
  destination: l.destination,
  truckType: l.truckType,
  distanceKm: l.distanceKm,
  isActive: l.isActive,
  carriers: l.carriers.map((lc) => lc.carrier),
});
