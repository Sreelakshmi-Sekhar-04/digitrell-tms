import type { Address } from '@prisma/client';

export const toAddressView = (a: Address) => ({
  id: a.id,
  name: a.name,
  city: a.city,
  line1: a.line1,
  kind: a.kind,
  consigneeName: a.consigneeName,
  gstin: a.gstin,
  state: a.state,
  pincode: a.pincode,
  contactName: a.contactName,
  contactPhone: a.contactPhone,
  hours: a.hours,
  isActive: a.isActive,
});

/**
 * The company at a location as the LR, e-way bill and delivery need it: the consignor at a pickup, the
 * consignee at a delivery. Fields are null on locations saved before they were asked.
 */
export const partyOf = (a: Address) => ({
  name: a.consigneeName,
  gstin: a.gstin,
  line1: a.line1,
  city: a.city,
  state: a.state,
  pincode: a.pincode,
  contactName: a.contactName,
  contactPhone: a.contactPhone,
});
