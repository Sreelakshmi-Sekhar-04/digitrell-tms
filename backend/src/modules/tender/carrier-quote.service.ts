import { prisma } from '../../lib/prisma';
import { HttpError, badRequest } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { inr } from '../../utils/format.utils';
import { toNumber } from '../../utils/number.utils';
import { notifyShipper } from '../notifications/notification.service';
import { auditWith, inTx, type After, type Db } from '../trips/trip.tx';
import { OFFER_CLOSED, afterRoundClosed, closeRoundIfDone, lockOpenTrip } from './tender.service';

/** What a carrier enters when it prices a broadcast quote request (already validated). */
export interface QuoteInput {
  amount: number;
  includes: string | null;
  truckTypeOffered: string | null;
  canPickupAt: Date | null;
  validUntil: Date | null;
  transitDays: number | null;
  note: string | null;
}

const CONTRACT_ONLY = () =>
  new HttpError(409, 'CONTRACT_RATE_ONLY', 'You have a contract rate for this lane: accept it or pass.');

/** The carrier's own row on an open BROADCAST round: REQUESTED, or QUOTED while the round is still open. */
async function openRow(tx: Parameters<typeof lockOpenTrip>[0], tripId: string, carrierId: string, now: Date) {
  const q = await tx.quote.findUnique({
    where: { tripId_carrierId: { tripId, carrierId } },
    include: { trip: true, carrier: { select: { name: true } } },
  });
  if (
    !q ||
    q.offeredAt == null ||
    !['REQUESTED', 'QUOTED'].includes(q.status) ||
    q.trip.sourcingMode !== 'BROADCAST' ||
    q.trip.carrierId ||
    q.trip.cancelledAt ||
    q.trip.quotesClosedAt ||
    (q.respondBy && q.respondBy.getTime() < now.getTime())
  )
    throw OFFER_CLOSED();
  const link = await tx.shipperCarrier.findUnique({
    where: { shipperId_carrierId: { shipperId: q.trip.shipperId, carrierId } },
    select: { isActive: true, carrier: { select: { status: true } } },
  });
  if (!link?.isActive || !['ACTIVE', 'INVITED'].includes(link.carrier.status))
    throw new HttpError(409, 'OFFER_CLOSED', 'This shipper no longer works with you');
  return q;
}

/** Non-contract carrier prices the load. REQUESTED -> QUOTED; re-quoting while the round is open updates in place. */
export async function submitQuote(tripId: string, carrierId: string, userId: string, input: QuoteInput) {
  const now = new Date();
  const r = await prisma.$transaction(async (tx) => {
    await lockOpenTrip(tx, tripId, now);
    const q = await openRow(tx, tripId, carrierId, now);
    if (q.rateCardLineId) throw CONTRACT_ONLY();
    if (input.validUntil && input.validUntil.getTime() <= now.getTime())
      throw badRequest('Check the fields below.', { validUntil: 'Quote valid until must be in the future.' });
    const upd = await tx.quote.updateMany({
      where: { id: q.id, status: { in: ['REQUESTED', 'QUOTED'] } },
      data: { status: 'QUOTED', ...input, ...NO_COUNTER, quotedAt: now, respondedById: userId, declineReason: null },
    });
    if (upd.count === 0) throw OFFER_CLOSED();
    const t = await tx.trip.findUniqueOrThrow({ where: { id: tripId }, select: { number: true, shipperId: true } });
    const revised = q.status === 'QUOTED';
    await notifyShipper(
      t.shipperId,
      {
        kind: 'QUOTE_RECEIVED',
        tripId,
        title: `${q.carrier.name} ${revised ? 'revised their quote on' : 'quoted'} ${t.number} at ${inr(input.amount)}`,
      },
      tx,
    );
    return { carrier: q.carrier.name, revised, previousAmount: revised ? toNumber(q.amount) : undefined, round: await closeRoundIfDone(tx, { id: tripId, sourcingMode: 'BROADCAST' }, now) };
  });
  await audit(
    userId,
    'QUOTE_SUBMITTED',
    { carrier: r.carrier, amount: input.amount, revised: r.revised, ...(r.previousAmount != null ? { previousAmount: r.previousAmount } : {}) },
    { tripId },
  );
  await afterRoundClosed(tripId, r.round);
}

/** What a non-contract carrier proposes as a counter offer (already validated). */
export interface CounterInput {
  freight: number;
  reason: string;
  additionalCharges: number | null;
  remarks: string | null;
}

type Money = { toString(): string } | null;

/** A counter offer's parts for the carrier's and the shipper's views, or null for a plain quote. */
export function counterOf(q: { counterReason: string | null; counterFreight: Money; additionalCharges: Money }) {
  if (q.counterReason == null) return null;
  return { freight: toNumber(q.counterFreight), additionalCharges: toNumber(q.additionalCharges), reason: q.counterReason };
}

/** Fields that clear a counter offer when the carrier sends a plain quote instead. */
const NO_COUNTER = { counterFreight: null, additionalCharges: null, counterReason: null };

/**
 * Non-contract carrier on a BROADCAST trip answers with a counter offer instead of a plain quote: freight,
 * optional additional charges, a reason and remarks. It is QUOTED at freight + charges, which the shipper
 * compares and awards like any quote. Contract carriers only accept or pass. Sending again while the round
 * is open revises it; a plain quote afterwards replaces it.
 */
export async function counterOffer(tripId: string, carrierId: string, userId: string, input: CounterInput) {
  const now = new Date();
  const total = Math.round((input.freight + (input.additionalCharges ?? 0)) * 100) / 100;
  const r = await prisma.$transaction(async (tx) => {
    await lockOpenTrip(tx, tripId, now);
    const q = await openRow(tx, tripId, carrierId, now);
    if (q.rateCardLineId) throw CONTRACT_ONLY();
    const upd = await tx.quote.updateMany({
      where: { id: q.id, status: { in: ['REQUESTED', 'QUOTED'] } },
      data: {
        status: 'QUOTED',
        amount: total,
        counterFreight: input.freight,
        additionalCharges: input.additionalCharges,
        counterReason: input.reason,
        note: input.remarks,
        // Terms of an earlier plain quote do not carry over to the counter offer.
        includes: null,
        truckTypeOffered: null,
        canPickupAt: null,
        validUntil: null,
        transitDays: null,
        quotedAt: now,
        respondedById: userId,
        declineReason: null,
      },
    });
    if (upd.count === 0) throw OFFER_CLOSED();
    const t = await tx.trip.findUniqueOrThrow({ where: { id: tripId }, select: { number: true, shipperId: true } });
    await notifyShipper(
      t.shipperId,
      {
        kind: 'QUOTE_RECEIVED',
        tripId,
        title: `${q.carrier.name} sent a counter offer on ${t.number}: ${inr(total)}`,
        body: input.reason,
      },
      tx,
    );
    return { carrier: q.carrier.name, round: await closeRoundIfDone(tx, { id: tripId, sourcingMode: 'BROADCAST' }, now) };
  });
  await audit(
    userId,
    'COUNTER_OFFER',
    { carrier: r.carrier, amount: total, freight: input.freight, additionalCharges: input.additionalCharges, reason: input.reason },
    { tripId },
  );
  await afterRoundClosed(tripId, r.round);
}

/**
 * Contract carrier on a BROADCAST trip agrees to its contract rate: QUOTED at that amount. Does not award.
 * Runs inside the caller's transaction; audits and round closing run after the commit.
 */
export async function acceptContractRateTx(db: Db, tripId: string, carrierId: string, userId: string): Promise<After> {
  const now = new Date();
  await lockOpenTrip(db, tripId, now);
  const q = await openRow(db, tripId, carrierId, now);
  if (!q.rateCardLineId || q.amount == null) throw new HttpError(409, 'USE_QUOTE', 'Send your rate for this shipment.');
  const upd = await db.quote.updateMany({
    where: { id: q.id, status: { in: ['REQUESTED', 'QUOTED'] } },
    data: { status: 'QUOTED', quotedAt: now, respondedById: userId },
  });
  if (upd.count === 0) throw OFFER_CLOSED();
  const t = await db.trip.findUniqueOrThrow({ where: { id: tripId }, select: { number: true, shipperId: true } });
  const amount = toNumber(q.amount)!;
  if (q.status === 'REQUESTED')
    await notifyShipper(
      t.shipperId,
      { kind: 'QUOTE_RECEIVED', tripId, title: `${q.carrier.name} agreed the contract rate on ${t.number}: ${inr(amount)}` },
      db,
    );
  const round = await closeRoundIfDone(db, { id: tripId, sourcingMode: 'BROADCAST' }, now);
  return async (meta) => {
    await auditWith(meta)(userId, 'QUOTE_SUBMITTED', { carrier: q.carrier.name, amount, contract: true }, { tripId });
    await afterRoundClosed(tripId, round, meta);
  };
}

export const acceptContractRate = (tripId: string, carrierId: string, userId: string): Promise<void> =>
  inTx((db) => acceptContractRateTx(db, tripId, carrierId, userId));
