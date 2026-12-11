import { prisma } from '../../lib/prisma';
import { HttpError, notFound } from '../../errors/http-error';
import { approveAwardTx, closeLapsedAward, loadTrip, rejectAwardTx } from '../tender/tender.service';
import { approveInvoiceTx, decideClaimByHeadTx, queryInvoiceTx } from '../billing/billing.service';
import { decideFixTx } from '../trips/exception.service';
import { inTx, type After, type Db } from '../trips/trip.tx';
import type { ShipperActor } from '../trips/trip.types';
import { syncDueTrips } from '../trips/trip.service';
import { toAwardItem, toClaimItem, toExceptionItem, toPaymentItem } from './approval.mapper';
import { parseRejection } from './approval.validation';
import type { ApprovalItem } from './approval.types';

export type { ApprovalItem } from './approval.types';

/** Everything waiting for a shipper decision, oldest first (also used by the Home dashboard). */
export async function listApprovals(companyId: string, db: Db = prisma): Promise<ApprovalItem[]> {
  await syncDueTrips(companyId);
  const pending = await db.approval.findMany({
    where: { companyId, status: 'PENDING' },
    orderBy: { createdAt: 'asc' },
  });
  const items: ApprovalItem[] = [];
  for (const a of pending) {
    if (!a.tripId) continue;
    const trip = await loadTrip(a.tripId, companyId, db);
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

async function pending(db: Db, id: string, companyId: string) {
  const a = await db.approval.findFirst({ where: { id, companyId } });
  if (!a || !a.tripId) throw notFound('That approval no longer exists.');
  if (a.status !== 'PENDING')
    throw new HttpError(409, 'DECIDED', 'Someone has already decided this. Refresh to see the latest.');
  return a;
}

/** Approve: award the chosen quote, approve the invoice for payment, the claim or the fix. State change for a caller's own transaction. */
export async function approveTx(db: Db, id: string, companyId: string, actor: ShipperActor): Promise<After> {
  const a = await pending(db, id, companyId);
  if (a.kind === 'AWARD') return approveAwardTx(db, a, actor);
  if (a.kind === 'PAYMENT') return approveInvoiceTx(db, a.tripId!, companyId, actor);
  if (a.kind === 'CLAIM') return decideClaimByHeadTx(db, a.id, companyId, actor, true, null);
  if (a.kind === 'EXCEPTION') return decideFixTx(db, a.tripId!, companyId, actor, true, null);
  throw new HttpError(409, 'NOT_WAITING', 'Carrier acceptance awards the trip directly; there is nothing to approve.');
}

/** Reject: turn the award down (the trip stays open), query the invoice back to the carrier (payment), or turn the claim or fix down. Reason required. */
export async function rejectTx(
  db: Db,
  id: string,
  companyId: string,
  actor: ShipperActor,
  reason: string,
): Promise<After> {
  const a = await pending(db, id, companyId);
  if (a.kind === 'AWARD') return rejectAwardTx(db, a, actor, reason);
  if (a.kind === 'PAYMENT') return queryInvoiceTx(db, a.tripId!, companyId, actor, reason);
  if (a.kind === 'CLAIM') return decideClaimByHeadTx(db, a.id, companyId, actor, false, reason);
  if (a.kind === 'EXCEPTION') return decideFixTx(db, a.tripId!, companyId, actor, false, reason);
  throw new HttpError(409, 'NOT_WAITING', 'Carrier acceptance awards the trip directly; there is nothing to reject.');
}

export async function approve(id: string, companyId: string, actor: ShipperActor) {
  try {
    await inTx((db) => approveTx(db, id, companyId, actor));
  } catch (e) {
    await closeLapsedAward(id, actor, e); // an award the round has moved past closes as rejected
    throw e;
  }
}

export async function reject(id: string, companyId: string, actor: ShipperActor, body: Record<string, unknown>) {
  await inTx(async (db) => {
    await pending(db, id, companyId); // a missing or decided approval is reported before a missing reason
    return rejectTx(db, id, companyId, actor, parseRejection(body));
  });
}
