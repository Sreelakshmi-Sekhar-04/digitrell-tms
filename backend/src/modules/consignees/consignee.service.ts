import type { Consignee, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import type { Actor } from '../../types/auth.types';
import { grantPortalLogin, loginStatus, revokePortalLogin } from '../portal-access/portal-login.service';
import { toConsigneeView } from './consignee.mapper';
import { parseConsignee, parseLoginEmail, type ConsigneeInput } from './consignee.validation';

/**
 * Consignee master (Master data → Consignees). Every query is scoped to the shipper company. Duplicates are refused
 * by company name, email or phone within the company; the 409 names the record that already exists.
 */

/** Same name ignoring case, spaces and punctuation ("Medchal DC" = "medchal d.c."). */
const nameKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

async function assertNoDuplicate(companyId: string, d: ConsigneeInput, exceptId?: string) {
  const phones = [d.mobile, d.altPhone].filter((x): x is string => !!x);
  const others = await prisma.consignee.findMany({
    where: { companyId, NOT: exceptId ? { id: exceptId } : undefined },
    select: { id: true, code: true, name: true, email: true, mobile: true, altPhone: true },
  });
  const fields: Record<string, string> = {};
  let match: (typeof others)[number] | undefined;
  for (const o of others) {
    if (d.name && nameKey(o.name) === nameKey(d.name)) {
      fields.name = `${o.code} ${o.name} already has this name.`;
      match ??= o;
    }
    if (d.email && o.email && o.email.toLowerCase() === d.email.toLowerCase()) {
      fields.email = `${o.code} ${o.name} already uses this email.`;
      match ??= o;
    }
    const theirs = [o.mobile, o.altPhone].filter(Boolean);
    if (phones.some((p) => theirs.includes(p))) {
      fields[d.mobile && theirs.includes(d.mobile) ? 'mobile' : 'altPhone'] = `${o.code} ${o.name} already uses this number.`;
      match ??= o;
    }
  }
  if (match)
    throw new HttpError(409, 'DUPLICATE', `This looks like ${match.code} ${match.name}, which already exists. Use that one or change the details.`, fields);
}

async function loadOwn(companyId: string, id: string) {
  const c = await prisma.consignee.findFirst({ where: { id, companyId } });
  if (!c) throw notFound('That consignee no longer exists.');
  return c;
}

async function viewOf(c: Consignee) {
  const logins = await loginStatus([c.userId]);
  return toConsigneeView(c, c.userId ? logins.get(c.userId) : undefined);
}

export async function listConsignees(companyId: string, q: string, includeInactive: boolean) {
  const term = q.trim();
  const where: Prisma.ConsigneeWhereInput = {
    companyId,
    ...(includeInactive ? {} : { isActive: true }),
    ...(term
      ? {
          OR: ['name', 'code', 'city', 'contactName', 'email', 'mobile'].map((k) => ({
            [k]: { contains: term, mode: 'insensitive' as const },
          })),
        }
      : {}),
  };
  const rows = await prisma.consignee.findMany({ where, orderBy: [{ isActive: 'desc' }, { name: 'asc' }], take: 200 });
  const logins = await loginStatus(rows.map((r) => r.userId));
  return { consignees: rows.map((c) => toConsigneeView(c, c.userId ? logins.get(c.userId) : undefined)) };
}

export async function getConsignee(companyId: string, id: string) {
  const c = await loadOwn(companyId, id);
  const trips = await prisma.trip.findMany({
    where: { shipperId: companyId, consigneeId: c.id },
    orderBy: { createdAt: 'desc' },
    take: 10,
    select: { id: true, number: true, status: true, createdAt: true },
  });
  return { consignee: await viewOf(c), shipments: trips };
}

export async function createConsignee(companyId: string, by: Actor, body: Record<string, unknown>) {
  const d = parseConsignee(body, false);
  await assertNoDuplicate(companyId, d);
  const c = await prisma.consignee.create({
    data: { ...(d as Prisma.ConsigneeUncheckedCreateInput), companyId, createdById: by.id },
  });
  await audit(by.id, 'CONSIGNEE_CREATED', { id: c.id, code: c.code, name: c.name });
  return { consignee: await viewOf(c) };
}

export async function updateConsignee(companyId: string, by: Actor, id: string, body: Record<string, unknown>) {
  const existing = await loadOwn(companyId, id);
  const d = parseConsignee(body, true);
  await assertNoDuplicate(companyId, { ...d, name: d.name, mobile: d.mobile, altPhone: d.altPhone }, existing.id);
  const deactivating = d.isActive === false && existing.isActive;
  const c = await prisma.$transaction(async (db) => {
    // A deactivated consignee loses its login at once.
    const extra = deactivating ? { loginEnabled: false } : {};
    const row = await db.consignee.update({ where: { id: existing.id }, data: { ...d, ...extra } });
    if (deactivating) await revokePortalLogin(db, existing.userId);
    return row;
  });
  await audit(by.id, deactivating ? 'CONSIGNEE_DEACTIVATED' : 'CONSIGNEE_UPDATED', {
    id: c.id,
    code: c.code,
    changes: Object.keys(d),
  });
  return { consignee: await viewOf(c) };
}

/** Gives the consignee a login (role CONSIGNEE); returns the invite link to send them, once. */
export async function enableLogin(companyId: string, by: Actor, id: string, body: Record<string, unknown>) {
  const c = await loadOwn(companyId, id);
  if (!c.isActive) throw badRequest('This consignee is deactivated. Reactivate it first.');
  const email = parseLoginEmail(body);
  const r = await prisma.$transaction(async (db) => {
    const g = await grantPortalLogin(db, { companyId, role: 'CONSIGNEE', name: c.contactName ?? c.name, email, userId: c.userId });
    await db.consignee.update({ where: { id: c.id }, data: { loginEnabled: true, userId: g.userId, email: c.email ?? email } });
    return g;
  });
  await audit(by.id, 'CONSIGNEE_LOGIN_ENABLED', { id: c.id, code: c.code, email, userId: r.userId });
  return { consignee: await viewOf(await loadOwn(companyId, id)), invitePath: r.invitePath };
}

/** Ends the consignee's login at once (sessions are closed). The link to the user is kept for history. */
export async function revokeLogin(companyId: string, by: Actor, id: string) {
  const c = await loadOwn(companyId, id);
  if (!c.loginEnabled) throw badRequest('This consignee has no active login.');
  await prisma.$transaction(async (db) => {
    await db.consignee.update({ where: { id: c.id }, data: { loginEnabled: false } });
    await revokePortalLogin(db, c.userId);
  });
  await audit(by.id, 'CONSIGNEE_LOGIN_REVOKED', { id: c.id, code: c.code, userId: c.userId });
  return { consignee: await viewOf(await loadOwn(companyId, id)) };
}

/** An active consignee of this shipper for a booking, or a 400 on the field. */
export async function consigneeForBooking(companyId: string, id: string, db: Prisma.TransactionClient | typeof prisma = prisma) {
  const c = await db.consignee.findFirst({ where: { id, companyId } });
  if (!c) throw badRequest('Pick one of your consignees.', { consigneeId: 'Pick one of your consignees.' });
  if (!c.isActive) throw badRequest('That consignee is deactivated.', { consigneeId: 'That consignee is deactivated.' });
  return c;
}
