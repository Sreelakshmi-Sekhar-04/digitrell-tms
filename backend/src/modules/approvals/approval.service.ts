import { prisma } from '../../lib/prisma';
import { HttpError, notFound } from '../../errors/http-error';
import { approveAward, loadTrip, rejectAward } from '../tender/tender.service';
import { approveInvoice, decideClaimByHead, queryInvoice } from '../billing/billing.service';
import { decideFix } from '../trips/exception.service';
import type { ShipperActor } from '../trips/trip.types';
import { syncDueTrips } from '../trips/trip.service';
import { toAwardItem, toClaimItem, toExceptionItem, toPaymentItem } from './approval.mapper';
import { parseRejection } from './approval.validation';
import type { ApprovalItem } from './approval.types';

export type { ApprovalItem } from './approval.types';

/** Everything waiting for a shipper decision, oldest first (also used by the Home dashboard). */
export async function listApprovals(companyId: string): Promise<ApprovalItem[]> {
  await syncDueTrips(companyId);
  const pending = await prisma.approval.findMany({
    where: { companyId, status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
  });
  const items: ApprovalItem[] = [];
  for (const a of pending) {
    if (!a.tripId) continue;
    const trip = await loadTrip(a.tripId, companyId);
    const item =
      a.kind === 'AWARD'
        ? toAwardItem(a, trip)
        : a.kind === 'PAYMENT'
        ? toPaymentItem(a, trip)
        : a.kind === 'CLAIM'
          ? toClaimItem(a, trip)
          : a.kind === 'EXCEPTION'
            ? toExceptionItem(a, trip)
            : null;
    if (item) items.push(item);
  }
  return items;
}

async function pending(id: string, companyId: string) {
  const a = await prisma.approval.findFirst({ where: { id, companyId } });
  if (!a || !a.tripId) throw notFound('That approval no longer exists.');
  if (a.status !== 'PENDING')
    throw new HttpError(409, 'DECIDED', 'Someone has already decided this. Refresh to see the latest.');
  return a;
}

/** Approve: award the quote the shipper chose (AWARD), or approve the invoice for payment. */
export async function approve(id: string, companyId: string, actor: ShipperActor) {
  const a = await pending(id, companyId);
  if (a.kind === 'AWARD') {
    await approveAward(a, actor);
    return;
  }
  if (a.kind === 'PAYMENT') return approveInvoice(a.tripId!, companyId, actor);
  if (a.kind === 'CLAIM') return decideClaimByHead(a.id, companyId, actor, true, null);
  if (a.kind === 'EXCEPTION') return decideFix(a.tripId!, companyId, actor, true, null);
  throw new HttpError(409, 'NOT_WAITING', 'Carrier acceptance awards the shipment directly; there is nothing to approve.');
}

/** Reject: not approve the accepted carrier and offer the next one (award), or query the invoice back to the carrier (payment). Reason required. */
export async function reject(id: string, companyId: string, actor: ShipperActor, body: Record<string, unknown>) {
  const a = await pending(id, companyId);
  const reason = parseRejection(body);
  if (a.kind === 'AWARD') return rejectAward(a, actor, reason);
  if (a.kind === 'PAYMENT') return queryInvoice(a.tripId!, companyId, actor, reason);
  if (a.kind === 'CLAIM') return decideClaimByHead(a.id, companyId, actor, false, reason);
  if (a.kind === 'EXCEPTION') return decideFix(a.tripId!, companyId, actor, false, reason);
  throw new HttpError(409, 'NOT_WAITING', 'Carrier acceptance awards the shipment directly; there is nothing to reject.');
}
