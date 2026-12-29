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
      // Only used to tell whether anyone at the carrier has (or has been given) a login.
      users: { where: { role: { not: 'DRIVER' } }, select: { id: true }, take: 1 },
    },
  },
} satisfies Prisma.ShipperCarrierInclude;
export type CarrierRow = Prisma.ShipperCarrierGetPayload<{ include: typeof carrierInclude }>;

/**
 * The name and owner's mobile belong to the carrier company. A shipper may correct them only while
 * the carrier hasn't joined, has no login yet (platform staff create one when they approve it) and
 * no other shipper lists it.
 */
export function identityEditable(
  c: { status: string; listedBy: { shipperId: string }[]; users: { id: string }[] },
  shipperId: string,
) {
  return c.status === 'INVITED' && c.users.length === 0 && c.listedBy.every((l) => l.shipperId === shipperId);
}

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
    // Not joined yet: waiting for DigitRell staff to approve it (no login), or approved and invited. No user details.
    joinState:
      c.status !== 'INVITED' ? null : c.users.length ? ('INVITED' as const) : ('AWAITING_APPROVAL' as const),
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
    // Shipper-only: most shipments per calendar month across all routes (null = no limit).
    monthlyShipmentLimit: r.monthlyShipmentLimit,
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
    canEditIdentity: identityEditable(c, r.shipperId),
  };
}
