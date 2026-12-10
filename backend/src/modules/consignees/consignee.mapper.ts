import type { Consignee } from '@prisma/client';
import type { loginStatus } from '../portal-access/portal-login.service';

type Login = ReturnType<Awaited<ReturnType<typeof loginStatus>>['get']>;

/** One-line address for lists and the booking picker. */
export const addressLine = (c: Consignee) =>
  [c.line1, c.line2, c.city, c.state, c.postalCode].filter(Boolean).join(', ') || null;

/** The consignee as the shipper desk sees it (master screens and booking picker). */
export function toConsigneeView(c: Consignee, login?: Login) {
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    contactName: c.contactName,
    email: c.email,
    mobile: c.mobile,
    altPhone: c.altPhone,
    line1: c.line1,
    line2: c.line2,
    city: c.city,
    state: c.state,
    country: c.country,
    postalCode: c.postalCode,
    address: addressLine(c),
    deliveryNotes: c.deliveryNotes,
    isActive: c.isActive,
    loginEnabled: c.loginEnabled,
    login: c.userId && login ? { email: login.email, state: login.state, invitePath: login.invitePath } : null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

/** The consignee summary on a shipment (shipper and carrier views). */
export const toConsigneeRef = (c: Consignee | null) =>
  c && { id: c.id, code: c.code, name: c.name, contactName: c.contactName, mobile: c.mobile, city: c.city, address: addressLine(c) };
