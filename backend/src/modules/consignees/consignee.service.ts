import type { Consignee, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import { accessView, dropPortalSessions } from '../users/portal-access.service';
import { notifyConsignee } from '../notifications/notification.service';
import type { ConsigneeInput } from './consignee.validation';
import { consigneeView, contactView, locationView } from './consignee.mapper';
import { codeOfState, gstinProblem, panProblem } from '../../lib/tax-ids';

/**
 * Consignee master (shipper master data) and the shipment's receiving party. A consignee belongs to one
 * shipper; the same company receiving many shipments is one record, so duplicates are refused.
 */

/** Statuses before a carrier is awarded: the drop can still move (within the same city). */
const PRE_AWARD = ['REQUEST_RECEIVED', 'BOOKED', 'QUOTES_REQUESTED', 'QUOTES_RECEIVED'];

/** Statuses after which the receiving party can no longer change (the goods are already handed over). */
const RECEIVED = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED'];

/** "Acme Traders Pvt. Ltd." → "acmetraderspvtltd": the duplicate key. */
export const nameKeyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** What the duplicate check compares: names (name and legal name), GSTIN, PAN, mobile, email. */
type DupKeys = Pick<ConsigneeInput, 'name' | 'legalName' | 'email' | 'phone' | 'gstin' | 'pan'>;

/**
 * Refuses a record that matches another of this shipper's consignees by GSTIN, name or legal name, email or mobile.
 * The same PAN with a different GSTIN is one company with several state registrations: not refused, returned
 * as `possibleDuplicates` instead.
 */
async function assertNotDuplicate(shipperId: string, d: DupKeys, exceptId?: string) {
  const others = await prisma.consignee.findMany({
    where: { shipperId, NOT: exceptId ? { id: exceptId } : undefined },
    select: {
      id: true,
      number: true,
      name: true,
      nameKey: true,
      legalName: true,
      email: true,
      phone: true,
      gstin: true,
      pan: true,
      isActive: true,
    },
  });
  const keys = [d.name, d.legalName].filter(Boolean).map((n) => nameKeyOf(n!));
  const hit = (c: (typeof others)[number], field: string, what: string) => {
    throw new HttpError(
      409,
      'DUPLICATE_CONSIGNEE',
      `${c.name} (${c.number}) already has this ${what}. Use that consignee instead of adding it again.`,
      { [field]: `Already saved as ${c.name} (${c.number}).` },
      { duplicateOf: { id: c.id, number: c.number, name: c.name, isActive: c.isActive } },
    );
  };
  for (const c of others) {
    if (d.gstin && c.gstin === d.gstin) hit(c, 'gstin', 'GSTIN');
    const theirs = [c.nameKey, c.legalName ? nameKeyOf(c.legalName) : null];
    if (keys.some((k) => theirs.includes(k)))
      hit(c, d.name && keys[0] === nameKeyOf(d.name) && theirs.includes(keys[0]) ? 'name' : 'legalName', 'name');
    if (d.email && c.email === d.email) hit(c, 'email', 'email');
    if (d.phone && c.phone === d.phone) hit(c, 'phone', 'mobile number');
  }
  // Same PAN, another GSTIN (or none yet): allowed, but worth a look.
  return others
    .filter((c) => d.pan && c.pan === d.pan && c.gstin !== d.gstin)
    .map((c) => ({ id: c.id, number: c.number, name: c.name }));
}

type TaxFields = Pick<ConsigneeInput, 'gstRegType' | 'gstin' | 'pan' | 'state'>;

/** GST rules that depend on several fields: unregistered has no GSTIN, GSTIN matches the state, PAN matches GSTIN. */
function checkTax(t: TaxFields) {
  const fields: Record<string, string> = {};
  if (t.gstRegType === 'UNREGISTERED' && t.gstin)
    fields.gstin = 'An unregistered consignee has no GSTIN. Clear it or change the GST registration type.';
  else if (t.gstin) {
    const p = gstinProblem(t.gstin, t.state);
    if (p) fields.gstin = p;
  }
  if (t.pan) {
    const p = panProblem(t.pan, t.gstin);
    if (p) fields.pan = p;
  }
  if (Object.keys(fields).length) throw badRequest('Please fix the highlighted fields.', fields);
}

/** Values derived from other fields: GST state code from the GSTIN, state code from the state name. */
const derived = (t: Pick<ConsigneeInput, 'gstin' | 'state'>) => ({
  gstStateCode: t.gstin ? t.gstin.slice(0, 2) : null,
  stateCode: codeOfState(t.state),
});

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

/** Search by name, legal name, GSTIN, PAN, contact, email, mobile, city or consignee ID. */
export async function listConsignees(shipperId: string, q: string, status: 'active' | 'inactive' | 'all') {
  const term = q.trim();
  const digits = term.replace(/\D/g, '');
  const where: Prisma.ConsigneeWhereInput = {
    shipperId,
    ...(status === 'all' ? {} : { isActive: status === 'active' }),
    ...(term
      ? {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { legalName: { contains: term, mode: 'insensitive' } },
            { gstin: { contains: term, mode: 'insensitive' } },
            { pan: { contains: term, mode: 'insensitive' } },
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
    include: {
      defaultAddress: true,
      users: { orderBy: { createdAt: 'asc' } },
      locations: { orderBy: [{ isActive: 'desc' }, { name: 'asc' }] },
      contacts: { orderBy: [{ isActive: 'desc' }, { name: 'asc' }] },
      _count: { select: { trips: true } },
    },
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
    locations: c.locations.map(locationView),
    contacts: c.contacts.map(contactView),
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
  const gstRegType = d.gstRegType ?? 'REGULAR';
  checkTax({ ...d, gstRegType });
  const possibleDuplicates = await assertNotDuplicate(shipperId, d);
  await checkAddress(shipperId, d.defaultAddressId);
  const c = await prisma.consignee.create({
    data: {
      shipperId,
      name: d.name!,
      nameKey: nameKeyOf(d.name!),
      legalName: d.legalName ?? null,
      tradeName: d.tradeName ?? null,
      businessType: d.businessType ?? null,
      gstRegType,
      gstin: d.gstin ?? null,
      pan: d.pan ?? null,
      cin: d.cin ?? null,
      otherRegistration: d.otherRegistration ?? null,
      designation: d.designation ?? null,
      area: d.area ?? null,
      district: d.district ?? null,
      paymentTerms: d.paymentTerms ?? null,
      deliveryWindow: d.deliveryWindow ?? null,
      remarks: d.remarks ?? null,
      ...derived(d),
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
  await audit(byId, 'CONSIGNEE_ADDED', { id: c.id, number: c.number, name: c.name, gstin: c.gstin });
  return { consignee: consigneeView(c, [], 0), possibleDuplicates };
}

export async function updateConsignee(shipperId: string, byId: string, existing: Consignee, d: ConsigneeInput) {
  // Rules that span fields are checked on the record as it will be after the change.
  const after = {
    name: d.name ?? existing.name,
    legalName: d.legalName !== undefined ? d.legalName : existing.legalName,
    gstRegType: d.gstRegType ?? (existing.gstRegType as ConsigneeInput['gstRegType']),
    gstin: d.gstin !== undefined ? d.gstin : existing.gstin,
    pan: d.pan !== undefined ? d.pan : existing.pan,
    state: d.state !== undefined ? d.state : existing.state,
  };
  checkTax(after);
  const possibleDuplicates = await assertNotDuplicate(
    shipperId,
    {
      name: d.name,
      legalName: d.legalName ?? undefined,
      email: d.email ?? undefined,
      phone: d.phone ?? undefined,
      gstin: after.gstin,
      pan: after.pan,
    },
    existing.id,
  );
  await checkAddress(shipperId, d.defaultAddressId);
  const c = await prisma.consignee.update({
    where: { id: existing.id },
    data: {
      ...d,
      ...(d.name ? { nameKey: nameKeyOf(d.name) } : {}),
      ...(d.gstin !== undefined || d.state !== undefined ? derived(after) : {}),
    },
    include: { defaultAddress: true, users: true, _count: { select: { trips: true } } },
  });
  // An inactive consignee loses portal access at once.
  if (d.isActive === false) await dropPortalSessions({ consigneeId: c.id });
  await audit(byId, d.isActive === false ? 'CONSIGNEE_DEACTIVATED' : 'CONSIGNEE_UPDATED', {
    id: c.id,
    changes: Object.keys(d),
  });
  return { consignee: consigneeView(c, c.users, c._count.trips), possibleDuplicates };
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
  pick: { locationId?: string | null; contactId?: string | null } = {},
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

  // The delivery location (the drop) and the receiving contact must belong to the chosen consignee.
  const location =
    pick.locationId && next
      ? await prisma.address.findFirst({
          where: { id: pick.locationId, companyId: shipperId, consigneeId: next.id, isActive: true },
        })
      : null;
  if (pick.locationId && !location)
    throw badRequest("Choose one of this consignee's delivery locations.", {
      locationId: "Choose one of this consignee's delivery locations.",
    });
  const contact =
    pick.contactId && next
      ? await prisma.consigneeContact.findFirst({ where: { id: pick.contactId, consigneeId: next.id, isActive: true } })
      : null;
  if (pick.contactId && !contact)
    throw badRequest("Choose one of this consignee's contacts.", {
      contactId: "Choose one of this consignee's contacts.",
    });

  const dropChanges = !!location && location.id !== trip.dropAddressId;
  if (dropChanges) {
    // The lane and its rate are fixed by the cities: before an award the drop may move within the same city only.
    if (!PRE_AWARD.includes(trip.status))
      throw new HttpError(409, 'LOCKED', 'The delivery location is fixed once a carrier is awarded.');
    if (location!.city.trim().toLowerCase() !== trip.dropAddress?.city.trim().toLowerCase())
      throw new HttpError(
        409,
        'REBOOK',
        `This shipment is priced for delivery in ${trip.dropAddress?.city}. Cancel and rebook to deliver to ${location!.city}.`,
      );
  }
  const consigneeSame = (next?.id ?? null) === trip.consigneeId;
  const contactChanges = (contact?.id ?? null) !== (trip.consigneeContactId ?? null) && (!!contact || !consigneeSame);
  if (consigneeSame && !dropChanges && !contactChanges) return { changed: false };
  if (!consigneeSame && trip.consigneeId && !reason)
    throw badRequest('Say why the consignee is changing.', { reason: 'Say why the consignee is changing.' });
  await prisma.trip.update({
    where: { id: trip.id },
    data: {
      consigneeId: next?.id ?? null,
      // A new consignee never keeps the previous one's contact.
      ...(!consigneeSame || contact ? { consigneeContactId: contact?.id ?? null } : {}),
      ...(dropChanges ? { dropAddressId: location!.id } : {}),
    },
  });
  if (!consigneeSame) {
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
  }
  if (dropChanges || contactChanges)
    await audit(
      byId,
      'DELIVERY_DETAILS_CHANGED',
      {
        location: dropChanges ? location!.name : null,
        contact: contact?.name ?? null,
      },
      { tripId: trip.id, reason: reason ?? undefined },
    );
  if (next && !consigneeSame)
    await notifyConsignee(next.id, {
      kind: 'SHIPMENT_INCOMING',
      tripId: trip.id,
      title: `Incoming shipment ${trip.number}${(location ?? trip.dropAddress) ? ` to ${(location ?? trip.dropAddress)!.city}` : ''}`,
      body: 'Open it to see the expected arrival and delivery details.',
    });
  if (trip.consigneeId && !consigneeSame)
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
