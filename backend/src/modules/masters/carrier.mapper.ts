import type { Prisma } from '@prisma/client';
import { isoDate } from '../../utils/format.utils';
import { daysToExpiry, expiringSoon, validity } from './rate-card.utils';

export const carrierInclude = {
  carrier: {
    select: {
      id: true,
      name: true,
      phone: true,
      status: true,
      carrierOn: { select: { lane: { select: { shipperId: true, isActive: true } } } },
      rateCardsGiven: {
        select: { shipperId: true, validFrom: true, validTo: true, _count: { select: { lines: true } } },
      },
      listedBy: { select: { shipperId: true } },
    },
  },
} satisfies Prisma.ShipperCarrierInclude;
export type CarrierRow = Prisma.ShipperCarrierGetPayload<{ include: typeof carrierInclude }>;

export function toCarrierView(r: CarrierRow) {
  const c = r.carrier;
  const card = c.rateCardsGiven.find((rc) => rc.shipperId === r.shipperId);
  const mine = c.rateCardsGiven.filter((rc) => rc.shipperId === r.shipperId);
  // Contract = a rate card with this shipper that has not ended (current or starting later).
  const contract = mine.some((rc) => validity(rc) !== 'EXPIRED');
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    relationship: contract ? ('CONTRACT' as const) : ('NON_CONTRACT' as const),
    contractEnded: !contract && mine.length > 0,
    status: c.status,
    contactName: r.contactName,
    contactPhone: r.contactPhone,
    email: r.email,
    city: r.city,
    address: r.address,
    gstin: r.gstin,
    pan: r.pan,
    notes: r.notes,
    // Shipper-only: never returned by any carrier endpoint.
    freightPoNumber: r.freightPoNumber,
    priority: r.priority,
    internalNote: r.internalNote,
    isActive: r.isActive,
    approvedLanes: c.carrierOn.filter((lc) => lc.lane.shipperId === r.shipperId && lc.lane.isActive).length,
    rateCard: card
      ? {
          rates: card._count.lines,
          validTo: isoDate(card.validTo),
          daysToExpiry: daysToExpiry(card),
          expiringSoon: expiringSoon(card),
        }
      : null,
    // The name and owner's mobile belong to the carrier company. A shipper may correct them only
    // while the carrier hasn't joined and no other shipper lists it.
    canEditIdentity: c.status === 'INVITED' && c.listedBy.every((l) => l.shipperId === r.shipperId),
  };
}
