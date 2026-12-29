import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { CARRIER_PRIVATE_ACTIONS } from '../../constants/carrier.constants';
import { getPolicy } from '../policies/policy.service';
import type { Prisma } from '@prisma/client';
import { toActivityRow, tripSummary } from '../trips/trip.mapper';
import { myTrips, loadExtras } from '../carrier/loads/load.service';
import { summary as carrierSummary, toActivity as carrierActivity } from '../carrier/loads/load.mapper';
import { listActivity } from '../activity/activity.service';
import { toMessageView } from '../assistant/assistant.mapper';
import { DAY_MS } from '../../constants/time.constants';
import { platformAudit } from './platform.audit';

/**
 * Read-only support views (docs/admin). Each call is one audited read: a SUPPORT_VIEW row with the reason the staff member
 * gave. Everything is built from the same mappers the company's own screens use, so staff see what that company sees and
 * nothing more (no budgets, no other carriers' quotes). Nothing here writes to a customer record, and there is no function
 * in this file that updates or deletes.
 */
const PAGE = 20;

/**
 * What the shipper's own trip list loads (same shape as tender.service tripInclude, which the platform area must not import:
 * it is the module that awards). `tripSummary` takes the full trip type, so a drift in the shape fails the compile.
 */
const tripInclude = {
  lane: true,
  pickupAddress: true,
  dropAddress: true,
  carrier: { select: { id: true, name: true } },
  quotes: { include: { carrier: true }, orderBy: [{ sequence: 'asc' as const }, { createdAt: 'asc' as const }] },
  approvals: { where: { kind: 'AWARD', status: 'PENDING' as const } },
  materials: { orderBy: { position: 'asc' as const } },
  documents: { orderBy: { createdAt: 'asc' as const } },
  goodsInvoices: { orderBy: { createdAt: 'asc' as const } },
  ewayBills: {
    where: { status: { in: ['ACTIVE', 'PENDING'] } },
    include: { invoice: { select: { number: true } } },
    orderBy: { createdAt: 'asc' as const },
  },
  claims: { orderBy: { createdAt: 'asc' as const } },
  invoices: { orderBy: { createdAt: 'desc' as const } },
  exceptions: { orderBy: { createdAt: 'desc' as const } },
} satisfies Prisma.TripInclude;

async function company(companyId: string) {
  const c = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true, name: true, type: true, status: true } });
  if (!c) throw notFound('No such company.');
  return c;
}

/** Staff see what the person saw in chat, minus internal tails, with any mobile number cut to its last four digits. */
export const maskPhones = (text: string) => text.replace(/(?<!\d)(?:\+?91[\s-]?)?[6-9](?:[\s-]?\d){9}(?!\d)/g, (m) => `******${m.replace(/\D/g, '').slice(-4)}`);

const seen = (staffId: string, companyId: string, reason: string, view: string, extra: Record<string, unknown> = {}) =>
  platformAudit(staffId, 'SUPPORT_VIEW', { companyId, reason, data: { view, ...extra } });

/** The company's shipments, newest first: a shipper's own bookings, or the loads a carrier was offered or won. */
export async function supportShipments(staffId: string, companyId: string, reason: string, q: { q?: string; page?: number }) {
  const c = await company(companyId);
  const page = Math.max(1, Number(q.page) || 1);
  const s = (q.q ?? '').trim().toLowerCase();
  let rows: Record<string, unknown>[];
  if (c.type === 'SHIPPER') {
    const podRule = (await getPolicy(c.id)).podRule;
    const trips = await prisma.trip.findMany({ where: { shipperId: c.id }, include: tripInclude, orderBy: { createdAt: 'desc' }, take: 500 });
    rows = trips.map((t) => tripSummary(t, podRule)).map(listRow);
  } else {
    const trips = await myTrips(c.id, {}, 500);
    const extras = await loadExtras(trips.map((t) => t.id));
    rows = trips.map((t) => carrierSummary(t, c.id, extras)).map(listRow);
  }
  if (s) rows = rows.filter((r) => [r.number, r.origin, r.destination, r.material, r.counterparty].some((x) => String(x ?? '').toLowerCase().includes(s)));
  await seen(staffId, c.id, reason, 'shipments', { q: s || null, page });
  return { company: c, shipments: rows.slice((page - 1) * PAGE, page * PAGE), page, pageSize: PAGE, total: rows.length };
}

/** Only the fields a support person needs to find a shipment; the full summary stays with the company's own screens. */
function listRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    number: r.number,
    status: r.status,
    origin: r.origin ?? null,
    destination: r.destination ?? null,
    material: r.material ?? null,
    pickupDate: r.pickupDate ?? null,
    counterparty: (r.carrier ?? r.shipper ?? null) as string | null,
    createdAt: r.createdAt ?? null,
  };
}

/** One shipment's header and timeline, exactly the activity that company's own users see. */
export async function supportShipment(staffId: string, companyId: string, tripId: string, reason: string) {
  const c = await company(companyId);
  let head: Record<string, unknown>;
  let timeline: { at: Date; actor?: string; text: string }[];
  if (c.type === 'SHIPPER') {
    const t = await prisma.trip.findFirst({ where: { id: tripId, shipperId: c.id }, include: tripInclude });
    if (!t) throw notFound('That shipment is not on this company.');
    const podRule = (await getPolicy(c.id)).podRule;
    head = listRow(tripSummary(t, podRule));
    const logs = await prisma.auditLog.findMany({ where: { tripId: t.id, action: { notIn: CARRIER_PRIVATE_ACTIONS } }, orderBy: { createdAt: 'desc' }, take: 100 });
    const users = new Map((await prisma.user.findMany({ where: { companyId: c.id }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    timeline = logs.map((l) => {
      const r = toActivityRow(l, users);
      return { at: r.at, actor: r.actor, text: r.text };
    });
  } else {
    const [t] = await myTrips(c.id, { id: tripId });
    if (!t) throw notFound('That shipment is not on this company.');
    const extras = await loadExtras([t.id]);
    head = listRow(carrierSummary(t, c.id, extras));
    const rows = await prisma.auditLog.findMany({ where: { tripId: t.id }, orderBy: { createdAt: 'desc' }, take: 100 });
    timeline = carrierActivity(t, c.id, rows);
  }
  await seen(staffId, c.id, reason, 'shipment', { tripId });
  return { company: c, shipment: head, timeline };
}

/** The company's own activity log (the same list its users open under Activity). A carrier's log is built from its own loads only. */
export async function supportAudit(staffId: string, companyId: string, reason: string, q: Record<string, unknown>) {
  const c = await company(companyId);
  let out: { page: number; pageSize: number; total: number; entries: unknown[] };
  if (c.type === 'SHIPPER') out = await listActivity(c.id, { q: q.q, days: q.days ?? 30, page: q.page });
  else {
    const page = Math.max(1, Number(q.page) || 1);
    const days = Number(q.days ?? 30) || 30;
    const text = String(q.q ?? '').trim().toUpperCase();
    const trips = (await myTrips(c.id, {}, 500)).filter((t) => !text || String(t.number).toUpperCase().includes(text));
    const rows = await prisma.auditLog.findMany({ where: { tripId: { in: trips.map((t) => t.id) }, createdAt: { gte: new Date(Date.now() - days * DAY_MS) } }, orderBy: { createdAt: 'desc' }, take: 1000 });
    const entries = trips
      .flatMap((t) =>
        carrierActivity(t, c.id, rows.filter((r) => r.tripId === t.id)).map((e, i) => ({ id: `${t.id}-${i}`, at: e.at, who: 'Carrier side', text: e.text, record: t.number as string | null, tripId: t.id as string | null })),
      )
      .sort((x, y) => y.at.getTime() - x.at.getTime());
    out = { page, pageSize: PAGE, total: entries.length, entries: entries.slice((page - 1) * PAGE, page * PAGE) };
  }
  await seen(staffId, c.id, reason, 'audit', { page: out.page });
  return { company: c, ...out };
}

/** Chat history: the assistant conversations of this company's people, user and assistant turns only (never tool calls). */
export async function supportChats(staffId: string, companyId: string, reason: string) {
  const c = await company(companyId);
  const rows = await prisma.assistantConversation.findMany({
    where: { companyId: c.id },
    include: { user: { select: { name: true } }, _count: { select: { messages: { where: { role: { in: ['user', 'assistant'] } } } } } },
    orderBy: { updatedAt: 'desc' },
    take: 50,
  });
  await seen(staffId, c.id, reason, 'chats');
  return { company: c, conversations: rows.map((r) => ({ id: r.id, title: r.title, person: r.user.name, updatedAt: r.updatedAt, messages: r._count.messages })) };
}

export async function supportChat(staffId: string, companyId: string, conversationId: string, reason: string) {
  const c = await company(companyId);
  const conv = await prisma.assistantConversation.findFirst({ where: { id: conversationId, companyId: c.id }, include: { user: { select: { name: true } } } });
  if (!conv) throw notFound('That conversation is not on this company.');
  const messages = await prisma.assistantMessage.findMany({ where: { conversationId: conv.id, role: { in: ['user', 'assistant'] } }, orderBy: { createdAt: 'asc' }, take: 300 });
  await seen(staffId, c.id, reason, 'chat', { conversationId });
  return { company: c, conversation: { id: conv.id, title: conv.title, person: conv.user.name }, messages: messages.map(toMessageView).map((m) => ({ ...m, content: maskPhones(m.content) })).filter((m) => m.content.trim()) };
}
