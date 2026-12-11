import type { Consignee, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import { accessView, dropPortalSessions } from '../users/portal-access.service';
import { notifyConsignee } from '../notifications/notification.service';
import type { ConsigneeInput } from './consignee.validation';
import { consigneeView } from './consignee.mapper';

/**
 * Consignee master (shipper master data) and the shipment's receiving party. A consignee belongs to one
 * shipper; the same company receiving many shipments is one record, so duplicates are refused.
 */

/** Statuses after which the receiving party can no longer change (the goods are already handed over). */
const RECEIVED = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED'];

/** "Acme Traders Pvt. Ltd." → "acmetraderspvtltd": the duplicate key. */
export const nameKeyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Refuses a record that matches another of this shipper's consignees by name, email or mobile. */
async function assertNotDuplicate(shipperId: string, d: ConsigneeInput, exceptId?: string) {
  const or: Prisma.ConsigneeWhereInput[] = [];
  if (d.name) or.push({ nameKey: nameKeyOf(d.name) });
  if (d.email) or.push({ email: d.email });
  if (d.phone) or.push({ phone: d.phone });
  if (!or.length) return;
  const dup = await prisma.consignee.findFirst({
    where: { shipperId, OR: or, NOT: exceptId ? { id: exceptId } : undefined },
  });
  if (!dup) return;
  const field =
    d.name && dup.nameKey === nameKeyOf(d.name) ? 'name' : d.email && dup.email === d.email ? 'email' : 'phone';
  const what = { name: 'name', email: 'email', phone: 'mobile number' }[field];
  throw new HttpError(
    409,
    'DUPLICATE_CONSIGNEE',
    `${dup.name} (${dup.number}) already has this ${what}. Use that consignee instead of adding it again.`,
    { [field]: `Already saved as ${dup.name} (${dup.number}).` },
    { duplicateOf: { id: dup.id, number: dup.number, name: dup.name, isActive: dup.isActive } },
  );
}

async function checkAddress(shipperId: string, id: string | null | undefined) {
  if (!id) return;
  const a = await prisma.address.findFirst({ where: { id, companyId: shipperId, isActive: true } });
  if (!a || a.kind === 'PICKUP')
    throw badRequest('Choose a saved drop address.', { defaultAddressId: 'Choose a saved drop address.' });
}

export async function loadConsignee(id: string, shipperId: string) {
  const c = await prisma.consignee.findFirst({ where: { id, shipperId } });
  if (!c) throw notFound('That consignee no longer exists.');
  return c;
}

/** Search by name, contact, email, mobile, city or consignee ID. */
export async function listConsignees(shipperId: string, q: string, includeInactive: boolean) {
  const term = q.trim();
  const digits = term.replace(/\D/g, '');
  const where: Prisma.ConsigneeWhereInput = {
    shipperId,
    ...(includeInactive ? {} : { isActive: true }),
    ...(term
      ? {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { contactName: { contains: term, mode: 'insensitive' } },
            { email: { contains: term, mode: 'insensitive' } },
            { city: { contains: term, mode: 'insensitive' } },
            { number: { contains: term, mode: 'insensitive' } },
            ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
          ],
        }
      : {}),
  };
  const rows = await prisma.consignee.findMany({
    where,
    include: { defaultAddress: true, users: true, _count: { select: { trips: true } } },
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    take: 200,
  });
  return rows.map((c) => consigneeView(c, c.users, c._count.trips));
}

export async function consigneeDetail(id: string, shipperId: string) {
  const c = await prisma.consignee.findFirst({
    where: { id, shipperId },
    include: { defaultAddress: true, users: { orderBy: { createdAt: 'asc' } }, _count: { select: { trips: true } } },
  });
  if (!c) throw notFound('That consignee no longer exists.');
  const trips = await prisma.trip.findMany({
    where: { consigneeId: c.id, shipperId },
    select: { id: true, number: true, status: true, pickupDate: true, dropAddress: { select: { city: true } } },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  return {
    ...consigneeView(c, c.users, c._count.trips),
    logins: c.users.map(accessView),
    recentShipments: trips.map((t) => ({
      id: t.id,
      number: t.number,
      status: t.status,
      pickupDate: t.pickupDate,
      dropCity: t.dropAddress?.city ?? null,
    })),
  };
}

export async function createConsignee(shipperId: string, byId: string, d: ConsigneeInput) {
  await assertNotDuplicate(shipperId, d);
  await checkAddress(shipperId, d.defaultAddressId);
  const c = await prisma.consignee.create({
    data: {
      shipperId,
      name: d.name!,
      nameKey: nameKeyOf(d.name!),
      contactName: d.contactName ?? null,
      email: d.email ?? null,
      phone: d.phone ?? null,
      altPhone: d.altPhone ?? null,
      line1: d.line1 ?? null,
      line2: d.line2 ?? null,
      city: d.city ?? null,
      state: d.state ?? null,
      country: d.country ?? 'India',
      postalCode: d.postalCode ?? null,
      deliveryNotes: d.deliveryNotes ?? null,
      defaultAddressId: d.defaultAddressId ?? null,
      createdById: byId,
    },
    include: { defaultAddress: true },
  });
  await audit(byId, 'CONSIGNEE_ADDED', { id: c.id, number: c.number, name: c.name });
  return consigneeView(c, [], 0);
}

export async function updateConsignee(shipperId: string, byId: string, existing: Consignee, d: ConsigneeInput) {
  await assertNotDuplicate(
    shipperId,
    { name: d.name, email: d.email ?? undefined, phone: d.phone ?? undefined },
    existing.id,
  );
  await checkAddress(shipperId, d.defaultAddressId);
  const c = await prisma.consignee.update({
    where: { id: existing.id },
    data: { ...d, ...(d.name ? { nameKey: nameKeyOf(d.name) } : {}) },
    include: { defaultAddress: true, users: true, _count: { select: { trips: true } } },
  });
  // An inactive consignee loses portal access at once.
  if (d.isActive === false) await dropPortalSessions({ consigneeId: c.id });
  await audit(byId, d.isActive === false ? 'CONSIGNEE_DEACTIVATED' : 'CONSIGNEE_UPDATED', {
    id: c.id,
    changes: Object.keys(d),
  });
  return consigneeView(c, c.users, c._count.trips);
}

/**
 * Sets (or changes, or clears) the receiving party of a shipment. Allowed until the goods are delivered;
 * every change is in the audit history with the previous consignee and the reason.
 */
export async function assignConsignee(
  tripId: string,
  shipperId: string,
  byId: string,
  consigneeId: string | null,
  reason: string | null,
) {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, shipperId },
    include: { consignee: true, dropAddress: true },
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  if (RECEIVED.includes(trip.status))
    throw new HttpError(409, 'WRONG_STATE', 'The consignee cannot be changed after delivery or cancellation.');
  const next = consigneeId
    ? await prisma.consignee.findFirst({ where: { id: consigneeId, shipperId, isActive: true } })
    : null;
  if (consigneeId && !next)
    throw badRequest('Choose one of your active consignees.', { consigneeId: 'Choose one of your active consignees.' });
  if ((next?.id ?? null) === trip.consigneeId) return { changed: false };
  if (trip.consigneeId && !reason)
    throw badRequest('Say why the consignee is changing.', { reason: 'Say why the consignee is changing.' });
  await prisma.trip.update({ where: { id: trip.id }, data: { consigneeId: next?.id ?? null } });
  const action = !trip.consigneeId ? 'CONSIGNEE_ASSIGNED' : next ? 'CONSIGNEE_CHANGED' : 'CONSIGNEE_REMOVED';
  await audit(
    byId,
    action,
    {
      from: trip.consignee?.name ?? null,
      fromId: trip.consigneeId,
      to: next?.name ?? null,
      toId: next?.id ?? null,
    },
    { tripId: trip.id, reason: reason ?? undefined },
  );
  if (next)
    await notifyConsignee(next.id, {
      kind: 'SHIPMENT_INCOMING',
      tripId: trip.id,
      title: `Incoming shipment ${trip.number}${trip.dropAddress ? ` to ${trip.dropAddress.city}` : ''}`,
      body: 'Open it to see the expected arrival and delivery details.',
    });
  if (trip.consigneeId && trip.consigneeId !== next?.id)
    await notifyConsignee(trip.consigneeId, {
      kind: 'SHIPMENT_REASSIGNED',
      tripId: trip.id,
      title: `${trip.number} is no longer addressed to you`,
    });
  return { changed: true };
}

/** The receiving-party history of a shipment, oldest first (from the audit log). */
export async function consigneeHistory(tripId: string) {
  const rows = await prisma.auditLog.findMany({
    where: { tripId, action: { in: ['CONSIGNEE_ASSIGNED', 'CONSIGNEE_CHANGED', 'CONSIGNEE_REMOVED'] } },
    orderBy: { createdAt: 'asc' },
  });
  const names = new Map(
    (
      await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.actor) } }, select: { id: true, name: true } })
    ).map((u) => [u.id, u.name]),
  );
  return rows.map((r) => {
    const d = (r.data ?? {}) as Record<string, string | null>;
    return {
      action: r.action,
      from: d.from ?? null,
      to: d.to ?? null,
      by: names.get(r.actor) ?? 'System',
      reason: r.reason,
      at: r.createdAt,
    };
  });
}
