import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { badRequest } from '../../errors/http-error';
import { maskPhones } from './platform.support.service';

/** The platform audit page: staff actions only (actorType PLATFORM), newest first, with filters. Secrets are stripped from each row. */
const PAGE = 25;
const SECRET_KEY = /token|password|hash|secret|link|url|cookie|authorization/i;

function clean(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return maskPhones(v.replace(/(https?:\/\/|www\.)\S+|\S*\/invite\/\S+/gi, '[link]'));
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => clean(x, depth + 1));
  if (v && typeof v === 'object' && depth < 4) return Object.fromEntries(Object.entries(v).filter(([k]) => !SECRET_KEY.test(k)).map(([k, x]) => [k, clean(x, depth + 1)]));
  return v;
}
const day = (s: string | undefined, name: string, end: boolean) => {
  if (!s) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(s).getTime())) throw badRequest(`${name} must be a date like 2026-12-31.`, { [name]: 'Use YYYY-MM-DD.' });
  return new Date(`${s}T${end ? '23:59:59.999' : '00:00:00.000'}+05:30`);
};

export async function listPlatformAudit(q: { staff?: string; company?: string; action?: string; from?: string; to?: string; page?: number }) {
  const from = day(q.from, 'from', false);
  const to = day(q.to, 'to', true);
  const where: Prisma.AuditLogWhereInput = {
    actorType: 'PLATFORM',
    ...(q.staff ? { actor: q.staff } : {}),
    ...(q.company ? { companyId: q.company } : {}),
    ...(q.action ? { action: q.action } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
  };
  const page = Math.max(1, Number(q.page) || 1);
  const [rows, total, staff, actions] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * PAGE, take: PAGE }),
    prisma.auditLog.count({ where }),
    prisma.platformUser.findMany({ select: { id: true, name: true, role: true }, orderBy: { name: 'asc' } }),
    prisma.auditLog.findMany({ where: { actorType: 'PLATFORM' }, distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const companyIds = [...new Set(rows.map((r) => r.companyId).filter((x): x is string => !!x))];
  const companies = new Map((await prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  return {
    page,
    pageSize: PAGE,
    total,
    entries: rows.map((r) => ({
      id: r.id,
      at: r.createdAt,
      staffId: r.actor,
      staff: names.get(r.actor) ?? 'Unknown staff',
      action: r.action,
      companyId: r.companyId,
      company: r.companyId ? (companies.get(r.companyId) ?? null) : null,
      reason: clean(r.reason ?? ''),
      data: clean(r.data ?? {}),
    })),
    filters: { staff, actions: actions.map((a) => a.action) },
  };
}
