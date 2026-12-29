import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { env } from '../../config/env';
import { newInvite } from '../users/user.service';
import { platformAudit } from './platform.audit';
import { PLATFORM_ADMIN } from './platform.constants';
import { waitingShipments } from './platform.accounts.service';
import { FIRST_ADMIN_ROLE, parseApproval, type CompanyProfileInput } from './platform.companies.validation';

type Db = Prisma.TransactionClient;

const monthStart = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
};

/** +91XXXXXX1234: staff see the last four digits only; the contact number on the company itself is shown whole. */
export const maskPhone = (p: string | null) => (p ? `${p.slice(0, 3)}${'*'.repeat(Math.max(0, p.length - 7))}${p.slice(-4)}` : null);

const profileOf = (c: { name: string; gstin: string | null; pan: string | null; address: string | null; phone: string | null }) => ({
  name: c.name,
  gstin: c.gstin,
  pan: c.pan,
  address: c.address,
  phone: c.phone,
});

/** The link a first admin opens to set a password. Shown only with the explicit dev opt-in PLATFORM_SHOW_INVITE_LINKS=1 outside production: staff never hold a way into a customer account. */
export const inviteLinkOf = (token: string | null) => (token && env.platformShowInviteLinks ? { invitePath: `/invite/${token}`, inviteUrl: `${env.appUrl}/invite/${token}` } : { invitePath: null, inviteUrl: null });

interface Row {
  id: string;
  name: string;
  type: 'SHIPPER' | 'CARRIER';
  status: string;
  suspendedAt: Date | null;
  suspendedReason: string | null;
  gstin: string | null;
  pan: string | null;
  address: string | null;
  phone: string | null;
  createdAt: Date;
  policy: unknown;
  carrierPolicy: unknown;
  invoiceSeries: unknown;
  users: { id: string; role: string; isActive: boolean; passwordHash: string | null; createdAt: Date }[];
}

/** The setup checklist, computed from what exists (never stored): Onboarding until every step is done, then Live. */
function checklistOf(c: Row, lrSeries: boolean) {
  const people = c.users.filter((u) => u.role !== 'DRIVER');
  const items =
    c.type === 'SHIPPER'
      ? [
          { key: 'admin_invited', label: 'First admin invited', done: people.length > 0 },
          { key: 'admin_joined', label: 'First admin has set a password', done: people.some((u) => u.passwordHash && u.isActive) },
          { key: 'policy', label: 'Approval policy set', done: !!c.policy },
        ]
      : [
          { key: 'admin_invited', label: 'First admin invited', done: people.length > 0 },
          { key: 'admin_joined', label: 'First admin has set a password', done: people.some((u) => u.passwordHash && u.isActive) },
          { key: 'lr_series', label: 'LR number series set', done: lrSeries },
          { key: 'invoice_series', label: 'Invoice number series set', done: !!c.invoiceSeries },
          { key: 'policy', label: 'Quote policy set', done: !!c.carrierPolicy },
        ];
  const complete = items.every((i) => i.done);
  const state = c.status === 'SUSPENDED' ? 'SUSPENDED' : complete ? 'LIVE' : 'ONBOARDING';
  return { items, done: items.filter((i) => i.done).length, total: items.length, state };
}

/**
 * A carrier a shipper added that nobody can sign in to yet: still INVITED with no people (drivers aside). Derived, never
 * stored; a platform admin approves it by creating its first owner.
 */
const isWaiting = (c: { type: string; status: string }, people: number) => c.type === 'CARRIER' && c.status === 'INVITED' && people === 0;
const WAITING: Prisma.CompanyWhereInput = { type: 'CARRIER', status: 'INVITED', users: { none: { role: { not: 'DRIVER' } } } };

/** Status as stored: invite acceptance flips INVITED to ACTIVE (users/invite.service.ts). */
const shownStatus = (c: Row) => c.status;

const include = {
  policy: { select: { companyId: true } },
  carrierPolicy: { select: { companyId: true } },
  invoiceSeries: { select: { companyId: true } },
  users: { select: { id: true, role: true, isActive: true, passwordHash: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
} satisfies Prisma.CompanyInclude;

const LIST_CAP = 500;

/** GET /companies: shippers and carriers with counts, last activity and the computed Onboarding / Live label. */
export async function listCompanies(q: { type?: string; status?: string; q?: string }) {
  const where: Prisma.CompanyWhereInput = {};
  if (q.type === 'SHIPPER' || q.type === 'CARRIER') where.type = q.type;
  if (q.q?.trim()) {
    const s = q.q.trim();
    where.OR = [{ name: { contains: s, mode: 'insensitive' } }, { gstin: { contains: s, mode: 'insensitive' } }];
  }
  if (q.status === 'SUSPENDED' || q.status === 'INVITED' || q.status === 'ACTIVE') where.status = q.status;
  if (q.status === 'WAITING_APPROVAL') where.AND = WAITING;
  const stateFilter = q.status === 'ONBOARDING' || q.status === 'LIVE';
  // The computed Onboarding / Live label is filtered before the 500 cap so a page never hides matches.
  const all = (await prisma.company.findMany({ where, include, orderBy: { createdAt: 'desc' }, ...(stateFilter ? {} : { take: LIST_CAP }) })) as unknown as Row[];
  const lr = await prisma.lrSeries.findMany({ where: { carrierId: { in: all.map((c) => c.id) } }, select: { carrierId: true } });
  const lrSet = new Set(lr.map((r) => r.carrierId));
  const checks = new Map(all.map((c) => [c.id, checklistOf(c, lrSet.has(c.id))]));
  const companies = (stateFilter ? all.filter((c) => checks.get(c.id)!.state === q.status) : all).slice(0, LIST_CAP);
  const ids = companies.map((c) => c.id);
  const since = monthStart();
  const [trucks, drivers, shipperMonth, carrierMonth, shipperLast, carrierLast] = await Promise.all([
    prisma.truck.groupBy({ by: ['carrierId'], where: { carrierId: { in: ids } }, _count: true }),
    prisma.driver.groupBy({ by: ['carrierId'], where: { carrierId: { in: ids } }, _count: true }),
    prisma.trip.groupBy({ by: ['shipperId'], where: { shipperId: { in: ids }, createdAt: { gte: since } }, _count: true }),
    prisma.trip.groupBy({ by: ['carrierId'], where: { carrierId: { in: ids }, createdAt: { gte: since } }, _count: true }),
    prisma.trip.groupBy({ by: ['shipperId'], where: { shipperId: { in: ids } }, _max: { updatedAt: true } }),
    prisma.trip.groupBy({ by: ['carrierId'], where: { carrierId: { in: ids } }, _max: { updatedAt: true } }),
  ]);
  const count = (rows: { _count: number }[], key: string) => new Map((rows as unknown as Record<string, unknown>[]).map((r) => [r[key] as string, Number(r._count)]));
  const latest = (rows: { _max: { updatedAt: Date | null } }[], key: string) => new Map((rows as unknown as Record<string, unknown>[]).map((r) => [r[key] as string, (r as { _max: { updatedAt: Date | null } })._max.updatedAt]));
  const m = { drivers: count(drivers as never, 'carrierId'), trucks: count(trucks as never, 'carrierId'), sMonth: count(shipperMonth as never, 'shipperId'), cMonth: count(carrierMonth as never, 'carrierId'), sLast: latest(shipperLast as never, 'shipperId'), cLast: latest(carrierLast as never, 'carrierId') };
  const out = companies.map((c) => {
    const check = checks.get(c.id)!;
    const mine = c.type === 'SHIPPER';
    return {
      id: c.id,
      name: c.name,
      type: c.type,
      status: shownStatus(c),
      state: check.state,
      waitingApproval: isWaiting(c, c.users.filter((u) => u.role !== 'DRIVER').length),
      checklist: { done: check.done, total: check.total },
      gstin: c.gstin,
      users: c.users.filter((u) => u.role !== 'DRIVER').length,
      drivers: mine ? 0 : m.drivers.get(c.id) ?? 0,
      trucks: mine ? 0 : m.trucks.get(c.id) ?? 0,
      shipmentsThisMonth: (mine ? m.sMonth : m.cMonth).get(c.id) ?? 0,
      lastActivity: (mine ? m.sLast : m.cLast).get(c.id) ?? null,
      createdAt: c.createdAt,
    };
  });
  // Counted over every company, so the console can point to them whatever the filters are.
  return { companies: out, waitingApproval: await prisma.company.count({ where: WAITING }) };
}

async function loadRow(id: string, db: Db | typeof prisma = prisma) {
  const c = (await db.company.findUnique({ where: { id }, include })) as unknown as Row | null;
  if (!c) throw notFound('No such company.');
  return c;
}

/** GET /companies/:id: profile, checklist, users (no passwords or tokens) and the number series. */
export async function companyDetail(id: string, role: string) {
  const c = await loadRow(id);
  const carrier = c.type === 'CARRIER';
  const [lr, inv, userRows, drivers, trucks, waiting] = await Promise.all([
    carrier ? lrSeriesView(id) : null,
    carrier ? invoiceSeriesView(id) : null,
    prisma.user.findMany({ where: { companyId: id, role: { not: 'DRIVER' } }, orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }] }),
    carrier ? prisma.driver.count({ where: { carrierId: id } }) : 0,
    carrier ? prisma.truck.count({ where: { carrierId: id } }) : 0,
    carrier ? waitingShipments(prisma, id) : [],
  ]);
  const check = checklistOf(c, !!lr);
  const waitingApproval = isWaiting(c, userRows.length);
  return {
    // Only while waiting: which shippers added it (names) and, for platform admins, the tax numbers they recorded. Nothing else of the shipper's record.
    approval: waitingApproval ? await approvalContext(id, role === PLATFORM_ADMIN) : null,
    company: {
      id: c.id,
      type: c.type,
      status: shownStatus(c),
      state: check.state,
      waitingApproval,
      suspendedAt: c.suspendedAt,
      suspendedReason: c.suspendedReason,
      createdAt: c.createdAt,
      ...profileOf(await prisma.company.findUniqueOrThrow({ where: { id } })),
    },
    checklist: check,
    users: userRows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      phone: maskPhone(u.phone),
      role: u.role,
      status: !u.isActive ? 'INACTIVE' : u.passwordHash ? 'ACTIVE' : 'INVITED',
      inviteExpired: !u.passwordHash && !!u.inviteExpiresAt && u.inviteExpiresAt < new Date(),
    })),
    counts: { drivers, trucks },
    series: carrier ? { lr, invoice: inv } : null,
    suspendImpact: { waitingShipments: waiting.length },
  };
}

// ---------- create ----------

/** Maps a unique-index clash (P2002) to the 409 for the field that clashed (gstin, email or phone). */
export function clashOf(e: unknown) {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') return null;
  const t = String((e.meta as { target?: unknown } | undefined)?.target ?? '');
  if (/gstin/i.test(t)) return conflict('A company with this GSTIN already exists.', { gstin: 'This GSTIN is already on DigitRell.' });
  if (/phone/i.test(t)) return conflict('Someone already uses this mobile number.', { adminPhone: 'This mobile number is already in use.' });
  return conflict('Someone already uses this email.', { adminEmail: 'This email is already in use.' });
}

const gstinLock = (tx: Db, gstin: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'platform-company-gstin:' + gstin}))`;

/** Companies whose name matches, ignoring case. lower() = lower(), not an insensitive filter: % and _ in a name must not act as wildcards. */
const sameNamed = (tx: Db, name: string, exceptId = '') => tx.$queryRaw<{ id: string; name: string; type: string }[]>`SELECT id, name, type::text AS type FROM "Company" WHERE lower(btrim(name)) = lower(btrim(${name})) AND id <> ${exceptId}`;

const DUPLICATE_NAME = 'Another company has this name. Check it is not the same business before continuing.';
const sameNameList = (rows: { name: string; type: string }[]) => `Same name already on DigitRell: ${rows.map((c) => `${c.name} (${c.type.toLowerCase()})`).join(', ')}.`;

/** Creates the company and its first admin (INVITED, one-time link) in one transaction, audited. Staff never choose a password. */
export async function createCompany(
  staffId: string,
  input: { type: 'SHIPPER' | 'CARRIER'; profile: CompanyProfileInput; adminName: string; adminEmail: string; adminPhone: string | null; approvalLimit: number | null; confirmDuplicateName: boolean },
) {
  const { type, profile, adminName, adminEmail, adminPhone, approvalLimit, confirmDuplicateName } = input;
  try {
    return await prisma.$transaction(async (tx) => {
      await gstinLock(tx, profile.gstin!);
      if (await tx.company.findFirst({ where: { gstin: profile.gstin } })) throw conflict('A company with this GSTIN already exists.', { gstin: 'This GSTIN is already on DigitRell.' });
      if (await tx.user.findFirst({ where: { email: adminEmail } })) throw conflict('Someone already uses this email.', { adminEmail: 'This email is already in use.' });
      if (adminPhone && (await tx.user.findFirst({ where: { phone: adminPhone } })))
        throw conflict('Someone already uses this mobile number.', { adminPhone: 'This mobile number is already in use.' });
      // The same warning as approval. A match waiting for approval should be approved, not duplicated.
      const sameName = await sameNamed(tx, profile.name);
      if (sameName.length && !confirmDuplicateName) {
        const waiting = await tx.company.findFirst({ where: { ...WAITING, id: { in: sameName.map((c) => c.id) } }, select: { id: true, name: true } });
        throw conflict(DUPLICATE_NAME, {
          duplicateName: sameNameList(sameName) + (waiting ? ` ${waiting.name} is a carrier waiting for approval: approve that one instead of making a second company.` : ''),
          ...(waiting ? { waitingCompanyId: waiting.id } : {}),
        });
      }
      const company = await tx.company.create({ data: { ...profile, name: profile.name, type, status: 'INVITED' } });
      const role = FIRST_ADMIN_ROLE[type];
      const user = await tx.user.create({
        data: {
          companyId: company.id,
          name: adminName,
          email: adminEmail,
          phone: adminPhone,
          role,
          approvalLimit: approvalLimit != null ? new Prisma.Decimal(approvalLimit) : null,
          ...newInvite(),
        },
      });
      await platformAudit(
        staffId,
        'COMPANY_CREATED',
        {
          companyId: company.id,
          after: { ...profileOf(company), type, status: company.status },
          data: { firstAdmin: { id: user.id, email: adminEmail, role }, ...(sameName.length ? { sameNameConfirmed: sameName.map((c) => c.id) } : {}) },
        },
        tx,
      );
      return { company: { id: company.id, name: company.name, type, status: 'INVITED' }, firstAdmin: { id: user.id, name: adminName, email: adminEmail, role }, ...inviteLinkOf(user.inviteToken) };
    });
  } catch (e) {
    // GSTIN, email and mobile are unique in the database, so a parallel create is caught here: name the field that clashed.
    throw clashOf(e) ?? e;
  }
}

// ---------- approve a carrier a shipper added ----------

/**
 * Who added the carrier. With `withTax` (platform admins, who approve) also each shipper's recorded GSTIN and PAN:
 * they are not verified, and a value the shippers disagree on is never offered as a prefill.
 */
async function approvalContext(carrierId: string, withTax: boolean) {
  const rows = await prisma.shipperCarrier.findMany({
    where: { carrierId },
    select: { createdAt: true, gstin: true, pan: true, shipper: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  const tax = (v: string | null) => v?.replace(/\s/g, '').toUpperCase() || null;
  const distinct = (key: 'gstin' | 'pan') => [...new Set(rows.map((r) => tax(r[key])).filter((v): v is string => !!v))];
  const gstins = distinct('gstin');
  const pans = distinct('pan');
  return {
    addedBy: rows.map((r) => ({ shipperId: r.shipper.id, name: r.shipper.name, addedAt: r.createdAt, ...(withTax ? { gstin: tax(r.gstin), pan: tax(r.pan) } : {}) })),
    ...(withTax
      ? { gstin: gstins.length === 1 ? gstins[0] : null, pan: pans.length === 1 ? pans[0] : null, gstinDisputed: gstins.length > 1, panDisputed: pans.length > 1 }
      : {}),
  };
}

/**
 * Gives a carrier that a shipper added its first login: the same company (so the shipper's list is untouched) gets its
 * profile and an invited owner. The owner sets their own password from the one-time link; the company stays INVITED
 * until then. The company row is locked, so of two parallel approvals only one creates an owner.
 */
export async function approveCompany(staffId: string, id: string, body: Record<string, unknown>) {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${id} FOR UPDATE`;
      const before = await tx.company.findUnique({ where: { id } });
      if (!before) throw notFound('No such company.');
      if (before.type !== 'CARRIER') throw conflict('Only carriers added by a shipper are approved here.');
      if (before.status === 'SUSPENDED') throw conflict('This company is suspended. Reactivate it before approving it.');
      const people = await tx.user.count({ where: { companyId: id, role: { not: 'DRIVER' } } });
      if (!isWaiting(before, people)) throw conflict('This carrier is not waiting for approval. It already has a login.');
      const { profile, adminName, adminEmail, adminPhone, verificationNote, confirmDuplicateName } = parseApproval(body, profileOf(before));
      await gstinLock(tx, profile.gstin!);
      if (await tx.company.findFirst({ where: { gstin: profile.gstin, NOT: { id } } })) throw conflict('A company with this GSTIN already exists.', { gstin: 'This GSTIN is already on DigitRell.' });
      if (await tx.user.findFirst({ where: { email: adminEmail } })) throw conflict('Someone already uses this email.', { adminEmail: 'This email is already in use.' });
      if (adminPhone && (await tx.user.findFirst({ where: { phone: adminPhone } })))
        throw conflict('Someone already uses this mobile number.', { adminPhone: 'This mobile number is already in use.' });
      // Names are not unique, so a match is only a warning: staff see it and send confirmDuplicateName to continue.
      const sameName = await sameNamed(tx, profile.name, id);
      if (sameName.length && !confirmDuplicateName) throw conflict(DUPLICATE_NAME, { duplicateName: sameNameList(sameName) });
      const company = await tx.company.update({ where: { id }, data: profile });
      const role = FIRST_ADMIN_ROLE.CARRIER;
      const user = await tx.user.create({ data: { companyId: id, name: adminName, email: adminEmail, phone: adminPhone, role, ...newInvite() } });
      await platformAudit(
        staffId,
        'COMPANY_APPROVED',
        {
          companyId: id,
          reason: verificationNote,
          before: profileOf(before),
          after: profileOf(company),
          // The audit page masks mobile numbers when it reads a row.
          data: { firstAdmin: { id: user.id, name: adminName, email: adminEmail, phone: adminPhone, role }, ...(sameName.length ? { sameNameConfirmed: sameName.map((c) => c.id) } : {}) },
        },
        tx,
      );
      return { company: { id, name: company.name, type: company.type, status: company.status }, firstAdmin: { id: user.id, name: adminName, email: adminEmail, role }, ...inviteLinkOf(user.inviteToken) };
    });
  } catch (e) {
    throw clashOf(e) ?? e;
  }
}

// ---------- edit profile ----------

export async function updateCompany(staffId: string, id: string, data: Partial<CompanyProfileInput>) {
  return prisma.$transaction(async (tx) => {
    // Company row first, then the GSTIN lock: the same order as approval, so the two cannot deadlock.
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${id} FOR UPDATE`;
    const before = await tx.company.findUnique({ where: { id } });
    if (!before) throw notFound('No such company.');
    if (data.gstin) {
      await gstinLock(tx, data.gstin);
      if (await tx.company.findFirst({ where: { gstin: data.gstin, NOT: { id } } })) throw conflict('A company with this GSTIN already exists.', { gstin: 'This GSTIN is already on DigitRell.' });
    }
    const after = await tx.company.update({ where: { id }, data });
    await platformAudit(staffId, 'COMPANY_PROFILE_UPDATED', { companyId: id, before: profileOf(before), after: profileOf(after) }, tx);
    return { company: { id, ...profileOf(after) } };
  }).catch((e) => {
    throw clashOf(e) ?? e;
  });
}

// ---------- resend the first admin's invite ----------

export async function resendInvite(staffId: string, companyId: string, userId?: string) {
  return prisma.$transaction(async (tx) => {
    const company = await tx.company.findUnique({ where: { id: companyId } });
    if (!company) throw notFound('No such company.');
    if (company.status === 'SUSPENDED') throw badRequest('This company is suspended. Reactivate it before sending a new invite.');
    const target = await tx.user.findFirst({
      where: { companyId, role: { not: 'DRIVER' }, passwordHash: null, isActive: true, ...(userId ? { id: userId } : {}) },
      orderBy: { createdAt: 'asc' },
    });
    if (!target) throw badRequest(userId ? 'That person has already joined or is not on this company.' : 'The first admin has already joined. Nobody here is waiting on an invite.');
    const user = await tx.user.update({ where: { id: target.id }, data: newInvite() });
    await platformAudit(staffId, 'INVITE_RESENT', { companyId, data: { userId: user.id, email: user.email, expiresAt: user.inviteExpiresAt } }, tx);
    return { user: { id: user.id, name: user.name, email: user.email }, ...inviteLinkOf(user.inviteToken) };
  });
}

// ---------- number series (never down, never reused) ----------

const lrNo = (prefix: string, n: number) => `${prefix}-${String(n).padStart(6, '0')}`;
const preview = (prefix: string, n: number) => lrNo(prefix, n);

export async function lrSeriesView(carrierId: string, db: Db | typeof prisma = prisma) {
  const s = await db.lrSeries.findUnique({ where: { carrierId } });
  if (!s) return null;
  const issued = await db.document.count({ where: { kind: 'LR', trip: { carrierId } } });
  return { prefix: s.prefix, nextNumber: s.nextNumber, preview: preview(s.prefix, s.nextNumber), issued, locked: issued > 0 };
}

export async function invoiceSeriesView(carrierId: string, db: Db | typeof prisma = prisma) {
  const s = await db.carrierInvoiceSeries.findUnique({ where: { companyId: carrierId } });
  if (!s) return null;
  const issued = await db.invoice.count({ where: { carrierId } });
  return { prefix: s.prefix, nextNumber: s.nextNumber, preview: `${s.prefix}/…/${String(s.nextNumber).padStart(4, '0')}`, issued, locked: issued > 0 };
}

async function carrierOnly(db: Db, id: string) {
  const c = await db.company.findUnique({ where: { id } });
  if (!c) throw notFound('No such company.');
  if (c.type !== 'CARRIER') throw badRequest('Number series belong to carriers.');
}

/** Highest sequence number already printed under this prefix (LR-style `PFX-000012`, invoice-style `PFX/26-27/0012`). */
const seqOf = (no: string | null) => Number(/(\d+)$/.exec(no ?? '')?.[1] ?? 0);

/**
 * The next number can only go up; the prefix can change only while nothing has been issued. Checked against the numbers
 * already issued, and the write is conditional so a number issued in parallel cannot be overtaken.
 */
function checkSeries(cur: { prefix: string; nextNumber: number } | null, issued: number, maxIssued: number, want: { prefix: string; nextNumber: number | null }, what: string) {
  const next = want.nextNumber ?? cur?.nextNumber ?? 1;
  const fields: Record<string, string> = {};
  if (cur && want.prefix !== cur.prefix && issued > 0) fields.prefix = `${what}s have been issued under ${cur.prefix}, so the prefix cannot change.`;
  if (cur && next < cur.nextNumber) fields.nextNumber = `The next number cannot go down (it is ${cur.nextNumber} now). Numbers are never reused.`;
  else if (next <= maxIssued && issued > 0 && (!cur || want.prefix === cur.prefix)) fields.nextNumber = `${what} number ${maxIssued} is already issued. Use ${maxIssued + 1} or higher.`;
  if (Object.keys(fields).length) throw badRequest('Please fix the highlighted fields.', fields);
  return next;
}

export async function setLrSeries(staffId: string, carrierId: string, want: { prefix: string; nextNumber: number | null }) {
  return prisma.$transaction(async (tx) => {
    await carrierOnly(tx, carrierId);
    const cur = await tx.lrSeries.findUnique({ where: { carrierId } });
    const docs = await tx.document.findMany({ where: { kind: 'LR', trip: { carrierId } }, select: { number: true } });
    const next = checkSeries(cur, docs.length, Math.max(0, ...docs.filter((d) => d.number?.startsWith((cur?.prefix ?? want.prefix) + '-')).map((d) => seqOf(d.number))), want, 'LR');
    if (cur) {
      // Conditional on the counter and prefix being what we read: a parallel LR cannot be overtaken or reused.
      const won = await tx.lrSeries.updateMany({ where: { carrierId, nextNumber: cur.nextNumber, prefix: cur.prefix }, data: { prefix: want.prefix, nextNumber: next } });
      if (won.count !== 1) throw conflict('LRs were issued while you were editing. Reload and try again.');
    } else await tx.lrSeries.create({ data: { carrierId, prefix: want.prefix, nextNumber: next } });
    await platformAudit(staffId, 'LR_SERIES_SET', { companyId: carrierId, before: cur ? { prefix: cur.prefix, nextNumber: cur.nextNumber } : null, after: { prefix: want.prefix, nextNumber: next } }, tx);
    return { lr: await lrSeriesView(carrierId, tx) };
  });
}

export async function setInvoiceSeries(staffId: string, carrierId: string, want: { prefix: string; nextNumber: number | null }) {
  return prisma.$transaction(async (tx) => {
    await carrierOnly(tx, carrierId);
    const cur = await tx.carrierInvoiceSeries.findUnique({ where: { companyId: carrierId } });
    const invs = await tx.invoice.findMany({ where: { carrierId }, select: { number: true } });
    const next = checkSeries(cur, invs.length, Math.max(0, ...invs.filter((i) => i.number.startsWith((cur?.prefix ?? want.prefix) + '/')).map((i) => seqOf(i.number))), want, 'Invoice');
    if (cur) {
      const won = await tx.carrierInvoiceSeries.updateMany({ where: { companyId: carrierId, nextNumber: cur.nextNumber, prefix: cur.prefix }, data: { prefix: want.prefix, nextNumber: next } });
      if (won.count !== 1) throw conflict('Invoices were raised while you were editing. Reload and try again.');
    } else await tx.carrierInvoiceSeries.create({ data: { companyId: carrierId, prefix: want.prefix, nextNumber: next } });
    await platformAudit(staffId, 'INVOICE_SERIES_SET', { companyId: carrierId, before: cur ? { prefix: cur.prefix, nextNumber: cur.nextNumber } : null, after: { prefix: want.prefix, nextNumber: next } }, tx);
    return { invoice: await invoiceSeriesView(carrierId, tx) };
  });
}
