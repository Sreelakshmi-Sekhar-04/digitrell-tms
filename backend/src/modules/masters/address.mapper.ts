import type { Address } from '@prisma/client';

export const toAddressView = (a: Address) => ({
  id: a.id,
  name: a.name,
  city: a.city,
  line1: a.line1,
  kind: a.kind,
  contactName: a.contactName,
  contactPhone: a.contactPhone,
  hours: a.hours,
  slotCapacity: a.slotCapacity,
  isActive: a.isActive,
});
