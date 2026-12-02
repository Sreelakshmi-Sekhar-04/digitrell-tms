import type { CarrierRate } from '@prisma/client';
import { isoDate } from '../../../utils/format.utils';
import { utcToday } from '../../../utils/date.utils';
import { toNumber } from '../../../utils/number.utils';

export function rateView(r: CarrierRate, shippers: Map<string, string>) {
  const t = utcToday().getTime();
  let status: 'INACTIVE' | 'EXPIRED' | 'UPCOMING' | 'ACTIVE';
  if (!r.isActive) status = 'INACTIVE';
  else if (r.validTo.getTime() < t) status = 'EXPIRED';
  else if (r.validFrom.getTime() > t) status = 'UPCOMING';
  else status = 'ACTIVE';
  const rate = toNumber(r.rate)!;
  const band = toNumber(r.bandPct)!;
  const cost = toNumber(r.tripCost);
  return {
    id: r.id,
    shipper: r.shipperId ? { id: r.shipperId, name: shippers.get(r.shipperId) ?? 'Unknown shipper' } : null,
    origin: r.origin,
    destination: r.destination,
    truckType: r.truckType,
    rate,
    bandPct: band,
    tripCost: cost,
    // Band shown on quote requests (fixed rule, rounded to the rupee).
    bandLow: Math.round(rate * (1 - band / 100)),
    bandHigh: Math.round(rate * (1 + band / 100)),
    marginPct: cost != null ? Math.round(((rate - cost) / rate) * 1000) / 10 : null,
    validFrom: isoDate(r.validFrom),
    validTo: isoDate(r.validTo),
    isActive: r.isActive,
    status,
  };
}
