import type { Address } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { toAddressView } from './address.mapper';
import { gstinStateError, parseAddress } from './address.validation';

/** The GSTIN must belong to the location's state; either may come from the stored location. */
export function assertGstinState(data: Record<string, unknown>, existing?: { gstin: string | null; state: string | null }) {
  const gstin = 'gstin' in data ? data.gstin : existing?.gstin;
  const state = 'state' in data ? data.state : existing?.state;
  const err = gstinStateError(gstin, state);
  if (err) throw badRequest('Check the fields below.', { gstin: err });
}

export async function assertUniqueName(companyId: string, name: unknown, exceptId?: string) {
  if (typeof name !== 'string') return;
  const dup = await prisma.address.findFirst({
    where: { companyId, name: { equals: name, mode: 'insensitive' }, NOT: exceptId ? { id: exceptId } : undefined },
  });
  if (dup) {
    throw conflict(`You already have a location called "${dup.name}".`, {
      name: 'This name is already used. Pick another or edit the existing one.',
    });
  }
}

export async function listAddresses(companyId: string, includeInactive: boolean) {
  const rows = await prisma.address.findMany({
    where: { companyId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: [{ isActive: 'desc' }, { city: 'asc' }, { name: 'asc' }],
  });
  return { addresses: rows.map(toAddressView) };
}

export async function createAddress(companyId: string, actorId: string, body: Record<string, unknown>) {
  const data = parseAddress(body, false);
  assertGstinState(data);
  await assertUniqueName(companyId, data.name);
  const a = await prisma.address.create({
    data: { ...(data as Omit<Address, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>), companyId },
  });
  await audit(actorId, 'ADDRESS_CREATED', { id: a.id, name: a.name });
  return { address: toAddressView(a) };
}

export async function updateAddress(companyId: string, actorId: string, id: string, body: Record<string, unknown>) {
  const existing = await prisma.address.findFirst({ where: { id, companyId } });
  if (!existing) throw notFound('That location no longer exists.');
  const data = parseAddress(body, true);
  assertGstinState(data, existing);
  await assertUniqueName(companyId, data.name, existing.id);
  const a = await prisma.address.update({ where: { id: existing.id }, data });
  await audit(actorId, 'ADDRESS_UPDATED', { id: a.id, changes: Object.keys(data) });
  return { address: toAddressView(a) };
}
