import type { Prisma } from '@prisma/client';
import { isoDate } from '../../utils/format.utils';
import { toNumber } from '../../utils/number.utils';
import { daysToExpiry, expiringSoon, validity } from './rate-card.utils';

export const rateCardInclude = {
  carrier: { select: { id: true, name: true, status: true } },
  lines: { orderBy: [{ origin: 'asc' }, { destination: 'asc' }, { truckType: 'asc' }] },
} satisfies Prisma.RateCardInclude;
export type RateCardRow = Prisma.RateCardGetPayload<{ include: typeof rateCardInclude }>;

export const toRateCardView = (c: RateCardRow) => ({
  id: c.id,
  carrier: c.carrier,
  validFrom: isoDate(c.validFrom),
  validTo: isoDate(c.validTo),
  validity: validity(c),
  daysToExpiry: daysToExpiry(c),
  expiringSoon: expiringSoon(c),
  notes: c.notes,
  updatedAt: c.updatedAt,
  lines: c.lines.map((l) => ({
    id: l.id,
    origin: l.origin,
    destination: l.destination,
    truckType: l.truckType,
    rate: toNumber(l.rate),
    detentionPerDay: toNumber(l.detentionPerDay),
    freeHours: l.freeHours,
    transitDays: l.transitDays,
  })),
});
