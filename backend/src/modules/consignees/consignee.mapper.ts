import type { Address, Consignee, ConsigneeContact, User } from '@prisma/client';

/** One consignee as the shipper's master data screen sees it. */
export function consigneeView(c: Consignee & { defaultAddress?: Address | null }, users: User[], shipments: number) {
  const active = users.filter((u) => u.isActive);
  return {
    id: c.id,
    number: c.number,
    name: c.name,
    legalName: c.legalName,
    tradeName: c.tradeName,
    businessType: c.businessType,
    gstRegType: c.gstRegType,
    gstin: c.gstin,
    pan: c.pan,
    gstStateCode: c.gstStateCode,
    cin: c.cin,
    otherRegistration: c.otherRegistration,
    designation: c.designation,
    area: c.area,
    district: c.district,
    stateCode: c.stateCode,
    paymentTerms: c.paymentTerms,
    deliveryWindow: c.deliveryWindow,
    remarks: c.remarks,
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
        legalName: c.legalName,
        gstRegType: c.gstRegType,
        gstin: c.gstin,
        pan: c.pan,
        contactName: c.contactName,
        phone: c.phone,
        email: c.email,
        line1: c.line1,
        line2: c.line2,
        area: c.area,
        city: c.city,
        district: c.district,
        state: c.state,
        postalCode: c.postalCode,
      }
    : null;

/** One delivery location (an Address row with consigneeId). */
export const locationView = (a: Address) => ({
  id: a.id,
  name: a.name,
  line1: a.line1,
  line2: a.line2,
  area: a.area,
  city: a.city,
  district: a.district,
  state: a.state,
  postalCode: a.postalCode,
  contactName: a.contactName,
  contactPhone: a.contactPhone,
  instructions: a.instructions,
  isActive: a.isActive,
});

export const contactView = (c: ConsigneeContact) => ({
  id: c.id,
  role: c.role,
  name: c.name,
  designation: c.designation,
  phone: c.phone,
  email: c.email,
  isActive: c.isActive,
});
