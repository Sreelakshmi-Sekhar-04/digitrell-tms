import type { Address, Consignee, User } from '@prisma/client';

/** One consignee as the shipper's master data screen sees it. */
export function consigneeView(c: Consignee & { defaultAddress?: Address | null }, users: User[], shipments: number) {
  const active = users.filter((u) => u.isActive);
  return {
    id: c.id,
    number: c.number,
    name: c.name,
    contactName: c.contactName,
    email: c.email,
    phone: c.phone,
    altPhone: c.altPhone,
    line1: c.line1,
    line2: c.line2,
    city: c.city,
    state: c.state,
    country: c.country,
    postalCode: c.postalCode,
    deliveryNotes: c.deliveryNotes,
    defaultAddress: c.defaultAddress
      ? { id: c.defaultAddress.id, name: c.defaultAddress.name, city: c.defaultAddress.city }
      : null,
    isActive: c.isActive,
    // NONE: no login. INVITED: link sent, not used yet. ACTIVE: at least one person can sign in.
    loginStatus: active.some((u) => u.passwordHash) ? 'ACTIVE' : active.length ? 'INVITED' : 'NONE',
    logins: active.length,
    shipments,
    createdAt: c.createdAt,
  };
}

/** The consignee as shown on a shipment (shipper side). */
export const tripConsigneeView = (c: Consignee | null) =>
  c
    ? {
        id: c.id,
        number: c.number,
        name: c.name,
        contactName: c.contactName,
        phone: c.phone,
        email: c.email,
        city: c.city,
      }
    : null;
