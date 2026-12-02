import type { Address } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { conflict, notFound } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { toAddressView } from './address.mapper';
import { parseAddress } from './address.validation';

export async function assertUniqueName(companyId: string, name: unknown, exceptId?: string) {
  if (typeof name !== 'string') return;
  const dup = await prisma.address.findFirst({
    where: { companyId, name: { equals: name, mode: 'insensitive' }, NOT: exceptId ? { id: exceptId } : undefined },
  });
  if (dup) {
    throw conflict(`You already have an address called "${dup.name}".`, {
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
  await assertUniqueName(companyId, data.name);
  const a = await prisma.address.create({
    data: { ...(data as Omit<Address, 'id' | 'companyId' | 'createdAt' | 'updatedAt'>), companyId },
  });
  await audit(actorId, 'ADDRESS_CREATED', { id: a.id, name: a.name });
  return { address: toAddressView(a) };
}

export async function updateAddress(companyId: string, actorId: string, id: string, body: Record<string, unknown>) {
  const existing = await prisma.address.findFirst({ where: { id, companyId } });
  if (!existing) throw notFound('That address no longer exists.');
  const data = parseAddress(body, true);
  await assertUniqueName(companyId, data.name, existing.id);
  const a = await prisma.address.update({ where: { id: existing.id }, data });
  await audit(actorId, 'ADDRESS_UPDATED', { id: a.id, changes: Object.keys(data) });
  return { address: toAddressView(a) };
}
