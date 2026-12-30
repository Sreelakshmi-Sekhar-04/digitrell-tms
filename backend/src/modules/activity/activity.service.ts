import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { CARRIER_PRIVATE_ACTIONS } from '../../constants/carrier.constants';
import { DAY_MS } from '../../constants/time.constants';
import { istDateTime } from '../../utils/date.utils';
import { ACTION_GROUPS, PAGE } from './activity.constants';
import { toActivityEntry } from './activity.mapper';
import { whatsappDriverNames } from '../driver/driver-actor';

/** One page of the company's activity log, filtered by search text, who, action type and days. */
export async function listActivity(companyId: string, q: Record<string, unknown>) {
  const [trips, users] = await Promise.all([
    prisma.trip.findMany({ where: { shipperId: companyId }, select: { id: true, number: true } }),
    prisma.user.findMany({ where: { companyId }, select: { id: true, name: true } }),
  ]);
  const tripNo = new Map(trips.map((t) => [t.id, t.number]));
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const text = String(q.q ?? '')
    .trim()
    .toUpperCase();
  const tripFilter = text ? trips.filter((t) => t.number.includes(text)).map((t) => t.id) : null;
  const who = String(q.who ?? 'all');
  const type = String(q.type ?? 'all');
  const days = Number(q.days ?? 7) || 7;

  const scope: Prisma.AuditLogWhereInput = {
    OR: [
      { tripId: { in: tripFilter ?? trips.map((t) => t.id) } },
      ...(tripFilter ? [] : [{ tripId: null, actor: { in: users.map((u) => u.id) } }]),
    ],
  };
  const where: Prisma.AuditLogWhereInput = {
    AND: [
      scope,
      { action: { not: 'LOGIN' } },
      { action: { notIn: CARRIER_PRIVATE_ACTIONS } },
      { createdAt: { gte: new Date(Date.now() - days * DAY_MS) } },
      ...(ACTION_GROUPS[type] ? [{ action: { in: ACTION_GROUPS[type] } }] : []),
      ...(who === 'people'
        ? [{ actor: { in: users.map((u) => u.id) } }]
        : who === 'agents'
          ? [{ actor: { notIn: users.map((u) => u.id) } }]
          : []),
    ],
  };
  const page = Math.max(1, Number(q.page ?? 1) || 1);
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE, take: PAGE }),
    prisma.auditLog.count({ where }),
  ]);
  // A driver acting on WhatsApp has no user: named from the driver record.
  const named = new Map([...userName, ...(await whatsappDriverNames(rows.map((l) => l.actor)))]);
  return {
    page,
    pageSize: PAGE,
    total,
    entries: rows.map((l) => toActivityEntry(l, named, tripNo)),
  };
}

/** The same log as CSV rows (header first), up to 40 pages. */
export async function activityCsvRows(companyId: string, query: Record<string, unknown>) {
  const all = [];
  let page = 1;
  for (;;) {
    const r = await listActivity(companyId, { ...query, page });
    all.push(...r.entries);
    if (page * r.pageSize >= r.total || page >= 40) break;
    page += 1;
  }
  const rows: (string | number | null)[][] = [
    ['Time (IST)', 'Who', 'Action', 'Record', 'Reason'],
    ...all.map((e) => [istDateTime(e.at), e.who, e.text, e.record ?? '', e.reason ?? '']),
  ];
  return rows;
}
