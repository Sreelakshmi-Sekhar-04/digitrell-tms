import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { badRequest, notFound } from '../../errors/http-error';
import { platformAudit } from './platform.audit';
import { COMPANY_SUSPENDED } from './platform.constants';
import { shortTitle, tellShipper } from '../notifications/notification.service';

/** Notice kind shown in the shipper's bell and chat when a carrier it is waiting on is suspended. */
export const CARRIER_SUSPENDED_NOTICE = 'CARRIER_SUSPENDED';


/** Shipments still waiting on this carrier's offer (not awarded to anyone): the ones a suspension would notify. */
export async function waitingShipments(db: Prisma.TransactionClient | typeof prisma, carrierId: string) {
  const rows = await db.quote.findMany({
    where: { carrierId, status: { in: ['QUEUED', 'REQUESTED', 'QUOTED'] }, trip: { carrierId: null, cancelledAt: null, status: { in: ['QUOTES_REQUESTED', 'QUOTES_RECEIVED'] } } },
    select: { trip: { select: { id: true, number: true, shipperId: true } } },
  });
  return [...new Map(rows.map((w) => [w.trip.id, w.trip])).values()];
}

const view = (c: { id: string; name: string; type: string; status: string; suspendedAt: Date | null; suspendedReason: string | null }) => ({
  id: c.id,
  name: c.name,
  type: c.type,
  status: c.status,
  suspendedAt: c.suspendedAt,
  suspendedReason: c.suspendedReason,
});

/**
 * Suspends a customer company: its users cannot sign in, every open session ends, and (as a carrier) it is never
 * offered loads. Nothing about its shipments is decided or changed: a shipper still waiting on a suspended carrier's offer is
 * told (bell and chat, on that shipment) and chooses another carrier itself. Offers are not cancelled or expired here.
 */
export async function suspendCompany(staffId: string, companyId: string, reason: string) {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) throw notFound('No such company.');
  if (company.status === COMPANY_SUSPENDED) throw badRequest('This company is already suspended.');
  const notices: { shipperId: string; tripId: string; number: string }[] = [];
  const updated = await prisma.$transaction(async (tx) => {
    const after = await tx.company.update({ where: { id: companyId }, data: { status: COMPANY_SUSPENDED, suspendedAt: new Date(), suspendedReason: reason } });
    const ended = await tx.session.deleteMany({ where: { user: { companyId } } });
    // Shipments still waiting on this carrier's offer (not yet awarded to anyone).
    const waiting = company.type === 'CARRIER' ? await waitingShipments(tx, companyId) : [];
    for (const t of waiting) notices.push({ shipperId: t.shipperId, tripId: t.id, number: t.number });
    await platformAudit(
      staffId,
      'COMPANY_SUSPENDED',
      { companyId, reason, before: view(company), after: view(after), data: { sessionsEnded: ended.count, shippersNotified: notices.map((n) => n.number) } },
      tx,
    );
    return after;
  });
  for (const n of notices)
    await tellShipper(n.shipperId, {
      kind: CARRIER_SUSPENDED_NOTICE,
      tripId: n.tripId,
      title: shortTitle(`${n.number}: ${company.name} is suspended`),
      body: `${company.name} is suspended and cannot take this load. ${n.number} is still waiting on it. Please choose another carrier.`,
    });
  return view(updated);
}

/** Reactivates a suspended company, back to the status it had before (ACTIVE or INVITED). */
export async function reactivateCompany(staffId: string, companyId: string) {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) throw notFound('No such company.');
  if (company.status !== COMPANY_SUSPENDED) throw badRequest('This company is not suspended.');
  const last = await prisma.auditLog.findFirst({ where: { companyId, action: 'COMPANY_SUSPENDED' }, orderBy: { createdAt: 'desc' } });
  const prior = (last?.data as { before?: { status?: string } } | null)?.before?.status;
  const status = prior === 'INVITED' ? 'INVITED' : 'ACTIVE';
  const updated = await prisma.$transaction(async (tx) => {
    const after = await tx.company.update({ where: { id: companyId }, data: { status, suspendedAt: null, suspendedReason: null } });
    await platformAudit(staffId, 'COMPANY_REACTIVATED', { companyId, before: view(company), after: view(after) }, tx);
    return after;
  });
  return view(updated);
}
