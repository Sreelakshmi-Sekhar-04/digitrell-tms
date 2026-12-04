import type { Approval } from '@prisma/client';
import { IST_TIME_ZONE } from '../../constants/time.constants';
import { inr } from '../../utils/format.utils';
import { toNumber } from '../../utils/number.utils';
import type { TripFull } from '../tender/tender.service';
import { currentInvoice, invoiceChecks } from '../billing/billing.service';
import type { Proposal } from '../trips/exception.service';
import type { ApprovalItem } from './approval.types';

const laneOf = (trip: TripFull) => `${trip.pickupAddress?.city} → ${trip.dropAddress?.city}`;

/** A carrier invoice waiting for payment approval; null when it is no longer waiting. */
export function toPaymentItem(a: Approval, trip: TripFull): ApprovalItem | null {
  const inv = currentInvoice(trip);
  if (!inv || inv.status !== 'RECEIVED') return null;
  const checks = invoiceChecks(trip, inv);
  const failed = checks.filter((c) => !c.ok);
  return {
    id: a.id,
    kind: 'PAYMENT',
    kindLabel: 'Payment',
    tripId: trip.id,
    ref: inv.number,
    summary: `Pay ${trip.carrier?.name} for ${trip.number} (${laneOf(trip)})`,
    reason: failed.length
      ? `Check: ${failed.map((c) => `${c.label.toLowerCase()} — ${c.detail}`).join('; ')}.`
      : 'POD accepted, invoice matches the award.',
    amount: toNumber(inv.total)!,
    createdAt: a.createdAt,
  };
}

/** A claim waiting for the Head – Logistics; null when it is no longer waiting. */
export function toClaimItem(a: Approval, trip: TripFull): ApprovalItem | null {
  const claim = trip.claims.find(
    (c) => c.id === (a.payload as { claimId?: string } | null)?.claimId && c.status === 'AWAITING_HEAD',
  );
  if (!claim) return null;
  return {
    id: a.id,
    kind: 'CLAIM',
    kindLabel: 'Claim',
    tripId: trip.id,
    ref: claim.number,
    summary: `Approve claim ${claim.number} ${inr(toNumber(claim.amount)!)} against ${trip.carrier?.name ?? 'the carrier'} for ${trip.number} (${laneOf(trip)})`,
    reason: `${claim.kind === 'DAMAGE' ? 'Damage' : 'Shortage'}, ${claim.qty} unit${claim.qty > 1 ? 's' : ''}: ${claim.description}. It is sent to the carrier only after you approve.`,
    amount: toNumber(claim.amount)!,
    createdAt: a.createdAt,
  };
}

/** A fix that costs the shipper money; null when no fix is waiting. */
export function toExceptionItem(a: Approval, trip: TripFull): ApprovalItem | null {
  const ex = trip.exceptions.find((x) => x.status === 'AWAITING_SHIPPER');
  const p = ex?.proposal as unknown as Proposal | null;
  if (!ex || !p) return null;
  const eta = p.newEta
    ? `New ETA ${new Date(p.newEta).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: IST_TIME_ZONE })}. `
    : '';
  return {
    id: a.id,
    kind: 'EXCEPTION',
    kindLabel: 'Exception fix',
    tripId: trip.id,
    ref: trip.number,
    summary: `${p.label} on ${laneOf(trip)}`,
    reason: `${ex.description}. ${eta}Extra ${inr(p.extraCost)}, billed to you.`,
    amount: p.extraCost,
    createdAt: a.createdAt,
  };
}

/** A broadcast award above someone's approval limit; null when the quote is no longer awardable. */
export function toAwardItem(a: Approval, trip: TripFull): ApprovalItem | null {
  const p = a.payload as { quoteId?: string; amount?: number; note?: string | null } | null;
  const q = trip.quotes.find((x) => x.id === p?.quoteId && x.status === 'QUOTED');
  if (!q || trip.carrierId || trip.cancelledAt) return null;
  const quoted = trip.quotes.filter((x) => x.status === 'QUOTED').length;
  return {
    id: a.id,
    kind: 'AWARD',
    kindLabel: 'Award',
    tripId: trip.id,
    ref: trip.number,
    summary: `Award ${trip.number} (${laneOf(trip)}) to ${q.carrier.name} at ${inr(toNumber(q.amount)!)}`,
    reason: `Chosen from ${quoted} ${quoted === 1 ? 'quote' : 'quotes'}.${p?.note ? ` Note: ${p.note}` : ''} Above the approval limit of the person who chose it.`,
    amount: toNumber(q.amount)!,
    quoted,
    createdAt: a.createdAt,
  };
}
