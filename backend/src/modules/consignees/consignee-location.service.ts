import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, notFound } from '../../errors/http-error';
import { loadConsignee } from './consignee.service';
import { contactView, locationView } from './consignee.mapper';
import type { ContactInput, LocationInput } from './consignee.validation';

/**
 * A consignee's delivery locations and contacts. A location is one of the shipper's own Address rows
 * (kind DROP, consigneeId set), so a shipment's drop address is simply the chosen location.
 */

async function assertFreeName(shipperId: string, name: string, exceptId?: string) {
  const clash = await prisma.address.findFirst({
    where: { companyId: shipperId, name, NOT: exceptId ? { id: exceptId } : undefined },
  });
  if (clash)
    throw new HttpError(
      409,
      'DUPLICATE_LOCATION',
      `You already have a saved address called "${name}". Address names must be different: add the area or a code, e.g. "${name} - Whitefield".`,
      { name: 'This name is already used by another saved address.' },
    );
}

async function loadLocation(consigneeId: string, shipperId: string, id: string) {
  const a = await prisma.address.findFirst({ where: { id, companyId: shipperId, consigneeId } });
  if (!a) throw notFound('That delivery location no longer exists.');
  return a;
}

export async function addLocation(shipperId: string, byId: string, consigneeId: string, d: LocationInput) {
  const c = await loadConsignee(consigneeId, shipperId);
  await assertFreeName(shipperId, d.name!);
  const a = await prisma.address.create({
    data: {
      companyId: shipperId,
      consigneeId: c.id,
      kind: 'DROP',
      name: d.name!,
      line1: d.line1!,
      city: d.city!,
      line2: d.line2 ?? null,
      area: d.area ?? null,
      district: d.district ?? null,
      state: d.state ?? null,
      postalCode: d.postalCode ?? null,
      contactName: d.contactName ?? null,
      contactPhone: d.contactPhone ?? null,
      instructions: d.instructions ?? null,
    },
  });
  await audit(byId, 'CONSIGNEE_LOCATION_ADDED', { consigneeId: c.id, id: a.id, name: a.name });
  return locationView(a);
}

export async function updateLocation(
  shipperId: string,
  byId: string,
  consigneeId: string,
  id: string,
  d: LocationInput,
) {
  await loadConsignee(consigneeId, shipperId);
  await loadLocation(consigneeId, shipperId, id);
  if (d.name) await assertFreeName(shipperId, d.name, id);
  const a = await prisma.address.update({ where: { id }, data: d });
  await audit(byId, d.isActive === false ? 'CONSIGNEE_LOCATION_DEACTIVATED' : 'CONSIGNEE_LOCATION_UPDATED', {
    consigneeId,
    id,
    changes: Object.keys(d),
  });
  return locationView(a);
}

/** Deactivates (never deletes): shipments that already used the location keep it. */
export const deactivateLocation = (shipperId: string, byId: string, consigneeId: string, id: string) =>
  updateLocation(shipperId, byId, consigneeId, id, { isActive: false });

async function loadContact(consigneeId: string, id: string) {
  const c = await prisma.consigneeContact.findFirst({ where: { id, consigneeId } });
  if (!c) throw notFound('That contact no longer exists.');
  return c;
}

export async function addContact(shipperId: string, byId: string, consigneeId: string, d: ContactInput) {
  const c = await loadConsignee(consigneeId, shipperId);
  const row = await prisma.consigneeContact.create({
    data: {
      consigneeId: c.id,
      name: d.name!,
      role: d.role ?? 'RECEIVING',
      designation: d.designation ?? null,
      phone: d.phone ?? null,
      email: d.email ?? null,
    },
  });
  await audit(byId, 'CONSIGNEE_CONTACT_ADDED', { consigneeId: c.id, id: row.id, name: row.name, role: row.role });
  return contactView(row);
}

export async function updateContact(shipperId: string, byId: string, consigneeId: string, id: string, d: ContactInput) {
  await loadConsignee(consigneeId, shipperId);
  await loadContact(consigneeId, id);
  const row = await prisma.consigneeContact.update({ where: { id }, data: d });
  await audit(byId, d.isActive === false ? 'CONSIGNEE_CONTACT_DEACTIVATED' : 'CONSIGNEE_CONTACT_UPDATED', {
    consigneeId,
    id,
    changes: Object.keys(d),
  });
  return contactView(row);
}

export const deactivateContact = (shipperId: string, byId: string, consigneeId: string, id: string) =>
  updateContact(shipperId, byId, consigneeId, id, { isActive: false });
