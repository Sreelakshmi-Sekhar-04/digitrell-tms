import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError, forbidden, notFound } from '../../errors/http-error';
import { toNumber } from '../../utils/number.utils';
import { audit } from '../../lib/audit';
import { getPolicy } from '../policies/policy.service';
import { inr } from '../../utils/format.utils';
import { broadcastEligible, matchContractLines } from './sourcing.service';
import { addDays, dayLabel, freeCarriers } from '../trips/availability.service';
import { loadWindow } from '../carrier/fleet/occupancy';
import { DAY_MS } from '../../constants/time.constants';
import { DEFAULT_TRIP_DAYS } from '../carrier/fleet/fleet.constants';
import { carrierHistory } from '../trips/carrier-history.service';
import { notifyCarrier, notifyOfferToCarrier, notifyShipper, tellShipper, tripNumber } from '../notifications/notification.service';
import { NOTICE } from '../notifications/notification.kinds';
import { assertCapacityTx } from '../masters/capacity.service';
import { auditWith, inTx, inTxValue, type After, type AuditMeta, type Db } from '../trips/trip.tx';

/*
 * Contract-rate offers. The shipper types no price. Trips have a sourcingMode: null (one-by-one waterfall,
 * below), CONTRACT (the one chosen carrier is offered its contract rate) or BROADCAST
 * (every eligible carrier asked; contract carriers Accept at their rate, others quote; the shipper awards).
 * Waterfall: every carrier with a valid rate-card line for
 * the trip's cities and truck type is a candidate, ordered by that rate. Only the lowest is offered
 * the load, at its contract rate; a pass or a missed deadline moves the offer to the next one.
 * The first carrier to accept is awarded the trip at the rate on its Quote row.
 */

export const tripInclude = {
  lane: true,
  pickupAddress: true,
  dropAddress: true,
  carrier: { select: { id: true, name: true } },
  quotes: {
    include: { carrier: true },
    orderBy: [{ sequence: 'asc' as const }, { createdAt: 'asc' as const }],
  },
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
export type TripFull = Prisma.TripGetPayload<{ include: typeof tripInclude }>;

/** Trip statuses before an award (QUOTES_RECEIVED is kept for old rows). */
export const OFFERING = ['QUOTES_REQUESTED', 'QUOTES_RECEIVED'] as const;

export const OFFER_CLOSED = () => new HttpError(409, 'OFFER_CLOSED', 'This quote request is no longer open to you.');

export async function loadTrip(tripId: string, shipperId?: string, db: Db = prisma) {
  const trip = await db.trip.findFirst({
    where: { id: tripId, ...(shipperId ? { shipperId } : {}) },
    include: tripInclude,
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  return trip;
}

// ---------- candidates ----------

export interface Candidate {
  carrierId: string;
  carrierName: string;
  rate: number;
  rateCardLineId: string;
  transitDays: number | null;
  /** Tie-break only: this shipper's own warnings (fewer first), then own on-time rate (higher first). */
  warnings: number;
  onTimePct: number | null;
}

export const noContractRate = (origin: string, destination: string, truckType: string) =>
  new HttpError(
    400,
    'NO_CONTRACT_RATE',
    `No contract rate for ${origin} → ${destination}, ${truckType}. Add one in Master data › Rate cards.`,
    {
      rate: `No contract rate for ${origin} → ${destination}, ${truckType}.`,
    },
  );

/**
 * Every carrier with a contract line for this city pair and truck type whose rate card is valid on
 * the pickup day (YYYY-MM-DD), who is active or invited (not inactive) and in the shipper's carrier list. Cheapest first; ties
 * go to the better performance score, then the name.
 */
export async function offerCandidates(
  shipperId: string,
  origin: string,
  destination: string,
  truckType: string,
  pickupDay: string,
): Promise<Candidate[]> {
  const lines = await matchContractLines(shipperId, origin, destination, truckType, pickupDay);
  const history = await carrierHistory(prisma, shipperId, [...new Set(lines.map((l) => l.carrierId))]);
  const out: Candidate[] = lines.map((l) => ({
    carrierId: l.carrierId,
    carrierName: l.carrierName,
    rate: l.rate,
    rateCardLineId: l.rateCardLineId,
    transitDays: l.transitDays,
    warnings: history.get(l.carrierId)?.warnings.length ?? 0,
    onTimePct: history.get(l.carrierId)?.onTime.pct ?? null,
  }));
  return out.sort(
    (a, b) =>
      a.rate - b.rate ||
      a.warnings - b.warnings ||
      (b.onTimePct ?? -1) - (a.onTimePct ?? -1) ||
      a.carrierName.localeCompare(b.carrierName),
  );
}

/** Quote rows for an ordered candidate list: the first is offered now, the rest wait in line. */
export function offerRows(candidates: Candidate[], windowHours: number, now = new Date()) {
  const respondBy = new Date(now.getTime() + windowHours * 3600_000);
  return {
    respondBy,
    rows: candidates.map((c, i) => ({
      carrierId: c.carrierId,
      amount: new Prisma.Decimal(c.rate),
      rateCardLineId: c.rateCardLineId,
      sequence: i + 1,
      status: i === 0 ? 'REQUESTED' : 'QUEUED',
      offeredAt: i === 0 ? now : null,
      respondBy: i === 0 ? respondBy : null,
    })),
  };
}

// ---------- shared helpers (also used by carrier-quote.service.ts) ----------

export type Tx = Prisma.TransactionClient;

/**
 * Serialises everything that changes an open trip (accept, pass, expiry, quote, award, broadcast).
 * Call it FIRST inside the $transaction: it takes a row lock on the trip and throws 409 OFFER_CLOSED
 * when the trip is already awarded, cancelled or past the offer stage. Later conditional updates
 * (quote status:'REQUESTED', trip carrierId:null) still apply as a second guard.
 */
export async function lockOpenTrip(tx: Tx, tripId: string, now: Date = new Date()): Promise<void> {
  const ok = await tx.trip.updateMany({
    where: { id: tripId, carrierId: null, cancelledAt: null, status: { in: [...OFFERING] } },
    data: { updatedAt: now },
  });
  if (ok.count === 0) throw OFFER_CLOSED();
}

/**
 * The offer is open for this carrier: a REQUESTED row (offeredAt set) on a trip still looking for a
 * carrier. Throws 409 OFFER_CLOSED otherwise. Does not check respondBy: a row past its deadline is
 * expired by expireOffers, so callers that accept input after the deadline must check it themselves.
 */
export async function openOffer(tx: Tx, tripId: string, carrierId: string) {
  const quote = await tx.quote.findFirst({
    where: { tripId, carrierId, status: 'REQUESTED' },
    include: { trip: true, carrier: { select: { name: true } } },
  });
  if (
    !quote ||
    quote.offeredAt == null ||
    quote.trip.status !== 'QUOTES_REQUESTED' ||
    quote.trip.cancelledAt ||
    quote.trip.carrierId ||
    (quote.respondBy != null && quote.respondBy < new Date())
  )
    throw OFFER_CLOSED();
  const link = await tx.shipperCarrier.findFirst({
    where: {
      shipperId: quote.trip.shipperId,
      carrierId,
      isActive: true,
      carrier: { status: { in: ['ACTIVE', 'INVITED'] } },
    },
    select: { carrierId: true },
  });
  if (!link) throw new HttpError(409, 'OFFER_CLOSED', 'This shipper no longer works with you.');
  return quote;
}

const laneOf = (t: {
  pickupAddress: { city: string } | null;
  dropAddress: { city: string } | null;
  lane: { origin: string; destination: string } | null;
}) => `${t.pickupAddress?.city ?? t.lane?.origin ?? ''} → ${t.dropAddress?.city ?? t.lane?.destination ?? ''}`;

interface AwardInfo {
  carrierId: string;
  carrier: string;
  amount: number;
  isContract: boolean;
  /** Carriers told the load went elsewhere. */
  lost: string[];
  /** Carriers whose open or queued offer was withdrawn. */
  withdrawn: string[];
  lostNames: string[];
  withdrawnNames: string[];
}

/**
 * Awards a QUOTED row inside the caller's transaction (after lockOpenTrip): trip AWARDED, quote
 * AWARDED + isWinner, other QUOTED -> LOST, REQUESTED/QUEUED -> WITHDRAWN. `userId` null = the tender agent.
 */
async function awardInTx(
  tx: Tx,
  tripId: string,
  quoteId: string,
  userId: string | null,
  now: Date,
): Promise<AwardInfo> {
  const quote = await tx.quote.findUniqueOrThrow({
    where: { id: quoteId },
    include: { carrier: { select: { name: true } } },
  });
  if (quote.status !== 'QUOTED' || quote.amount == null) throw OFFER_CLOSED();
  const trip = await tx.trip.updateMany({
    where: { id: tripId, carrierId: null, cancelledAt: null, status: { in: [...OFFERING] } },
    data: {
      status: 'AWARDED',
      carrierId: quote.carrierId,
      awardedAmount: quote.amount,
      awardedAt: now,
      awardedById: userId,
    },
  });
  if (trip.count === 0) throw OFFER_CLOSED();
  await tx.trip.updateMany({ where: { id: tripId, quotesClosedAt: null }, data: { quotesClosedAt: now } });
  const won = await tx.quote.updateMany({
    where: { id: quote.id, status: 'QUOTED' },
    data: { status: 'AWARDED', isWinner: true, respondedById: userId },
  });
  if (won.count === 0) throw OFFER_CLOSED(); // rolls the trip update back
  const others = await tx.quote.findMany({
    where: { tripId, id: { not: quote.id }, status: { in: ['QUOTED', 'REQUESTED', 'QUEUED'] } },
    select: { id: true, carrierId: true, status: true, carrier: { select: { name: true } } },
  });
  await tx.quote.updateMany({
    where: { id: { in: others.filter((o) => o.status === 'QUOTED').map((o) => o.id) }, status: 'QUOTED' },
    data: { status: 'LOST' },
  });
  await tx.quote.updateMany({
    where: { id: { in: others.filter((o) => o.status !== 'QUOTED').map((o) => o.id) } },
    data: { status: 'WITHDRAWN' },
  });
  await tx.approval.updateMany({
    where: { tripId, kind: 'AWARD', status: 'PENDING' },
    data: { status: 'REJECTED', reason: 'Awarded', decidedAt: now },
  });
  return {
    carrierId: quote.carrierId,
    carrier: quote.carrier.name,
    amount: toNumber(quote.amount)!,
    isContract: quote.rateCardLineId != null,
    lost: others.filter((o) => o.status === 'QUOTED').map((o) => o.carrierId),
    withdrawn: others.filter((o) => o.status !== 'QUOTED').map((o) => o.carrierId),
    lostNames: others.filter((o) => o.status === 'QUOTED').map((o) => o.carrier.name),
    withdrawnNames: others.filter((o) => o.status !== 'QUOTED').map((o) => o.carrier.name),
  };
}

/** Tells the carriers an award left behind. Never throws (bells must not fail an award). */
async function notifyAwardOutcome(tripId: string, a: AwardInfo) {
  const number = await tripNumber(tripId);
  await notifyCarrier(a.carrierId, {
    kind: 'OFFER_ACCEPTED',
    tripId,
    title: `You won ${number} at ${inr(a.amount)}`,
    body: 'Assign a truck and driver.',
  });
  for (const id of a.lost)
    await notifyCarrier(id, {
      kind: 'OFFER_LOST',
      tripId,
      title: `${number} went to another carrier`,
      body: 'Your quote was not chosen.',
    });
  for (const id of a.withdrawn)
    await notifyCarrier(id, {
      kind: 'OFFER_WITHDRAWN',
      tripId,
      title: `Offer for ${number} withdrawn: the shipment is awarded`,
    });
}

// ---------- rows for a new-mode booking ----------

/**
 * CONTRACT rows: the chosen carrier is REQUESTED at its contract rate, answering by respondBy.
 * (Older trips may hold several rows; whoever accepted first was awarded.)
 */
export function contractRows(
  carriers: { carrierId: string; rate: number; rateCardLineId: string }[],
  windowHours: number,
  now = new Date(),
) {
  const respondBy = new Date(now.getTime() + windowHours * 3600_000);
  const sorted = [...carriers].sort((a, b) => a.rate - b.rate);
  return {
    respondBy,
    rows: sorted.map((c, i) => ({
      carrierId: c.carrierId,
      amount: new Prisma.Decimal(c.rate),
      rateCardLineId: c.rateCardLineId,
      sequence: i + 1,
      status: 'REQUESTED',
      offeredAt: now,
      respondBy,
    })),
  };
}

/**
 * BROADCAST rows: every eligible carrier is REQUESTED with the same deadline. Contract carriers carry
 * their contract amount and rateCardLineId (they Accept to quote at that rate); others have no amount
 * until they quote.
 */
export function broadcastRows(
  carriers: { carrierId: string; rate: number | null; rateCardLineId: string | null }[],
  windowHours: number,
  now = new Date(),
) {
  const respondBy = new Date(now.getTime() + windowHours * 3600_000);
  return {
    respondBy,
    rows: carriers.map((c, i) => ({
      carrierId: c.carrierId,
      amount: c.rate != null ? new Prisma.Decimal(c.rate) : null,
      rateCardLineId: c.rateCardLineId,
      sequence: i + 1,
      status: 'REQUESTED',
      offeredAt: now,
      respondBy,
    })),
  };
}

// ---------- advancing the line ----------

/**
 * Waterfall only (sourcingMode null): offers the load to the next carrier in line, or closes the
 * request when none is left. Conditional updates make a second caller a no-op.
 */
async function offerNext(
  tx: Tx,
  tripId: string,
  windowHours: number,
  now: Date,
): Promise<{ offeredTo: { carrierId: string; carrier: string; amount: number; sequence: number; of: number } | null }> {
  const next = await tx.quote.findFirst({
    where: { tripId, status: 'QUEUED' },
    orderBy: { sequence: 'asc' },
    include: { carrier: { select: { name: true } } },
  });
  if (!next) {
    await tx.trip.updateMany({
      where: { id: tripId, status: 'QUOTES_REQUESTED', quotesClosedAt: null },
      data: { quotesClosedAt: now },
    });
    return { offeredTo: null };
  }
  const respondBy = new Date(now.getTime() + windowHours * 3600_000);
  const claimed = await tx.quote.updateMany({
    where: { id: next.id, status: 'QUEUED' },
    data: { status: 'REQUESTED', offeredAt: now, respondBy },
  });
  if (claimed.count === 0) return { offeredTo: null };
  await tx.trip.update({ where: { id: tripId }, data: { quoteDeadline: respondBy } });
  const of = await tx.quote.count({ where: { tripId } });
  return {
    offeredTo: {
      carrierId: next.carrierId,
      carrier: next.carrier.name,
      amount: toNumber(next.amount)!,
      sequence: next.sequence ?? 0,
      of,
    },
  };
}

export interface RoundResult {
  closed: boolean;
  /** QUOTED rows when the round closed (BROADCAST). */
  quoted: number;
  /** Set when an AUTO_LOWEST lane awarded the lowest quote within budget on close. */
  autoAwarded: AwardInfo | null;
}

/**
 * New modes only (trip.sourcingMode != null): closes the round when no REQUESTED row is left. Call it
 * inside the same transaction, after lockOpenTrip and after the row you changed. It sets quotesClosedAt,
 * moves a BROADCAST trip with at least one QUOTED row to QUOTES_RECEIVED (else it stays QUOTES_REQUESTED:
 * "no quotes"), and on a lane with awardRule AUTO_LOWEST awards the lowest QUOTED row that is
 * within the trip's budget and not past validUntil (no budget = no auto-award). Idempotent: a trip
 * already closed returns { closed: false }. Waterfall trips (null) return { closed: false } untouched.
 * It does not expire rows past their respondBy; expireOffers does, so a round with a late row stays open
 * until that sweep. Afterwards call afterRoundClosed(tripId, result) outside the transaction.
 */
export async function closeRoundIfDone(
  tx: Tx,
  trip: { id: string; sourcingMode: 'CONTRACT' | 'BROADCAST' | null },
  now: Date = new Date(),
): Promise<RoundResult> {
  const none: RoundResult = { closed: false, quoted: 0, autoAwarded: null };
  if (!trip.sourcingMode) return none;
  if ((await tx.quote.count({ where: { tripId: trip.id, status: 'REQUESTED' } })) > 0) return none;
  const claimed = await tx.trip.updateMany({
    where: {
      id: trip.id,
      status: { in: [...OFFERING] },
      carrierId: null,
      cancelledAt: null,
      quotesClosedAt: null,
    },
    data: { quotesClosedAt: now },
  });
  if (claimed.count === 0) return none;
  const quoted = await tx.quote.count({ where: { tripId: trip.id, status: 'QUOTED' } });
  if (trip.sourcingMode !== 'BROADCAST' || quoted === 0) return { closed: true, quoted, autoAwarded: null };
  await tx.trip.updateMany({ where: { id: trip.id, status: 'QUOTES_REQUESTED' }, data: { status: 'QUOTES_RECEIVED' } });
  const t = await tx.trip.findUniqueOrThrow({ where: { id: trip.id }, include: { lane: true } });
  if (t.lane?.awardRule !== 'AUTO_LOWEST' || t.budget == null) return { closed: true, quoted, autoAwarded: null };
  const lowest = await tx.quote.findFirst({
    where: {
      tripId: trip.id,
      status: 'QUOTED',
      amount: { lte: t.budget },
      OR: [{ validUntil: null }, { validUntil: { gte: now } }],
    },
    orderBy: [{ amount: 'asc' }, { quotedAt: 'asc' }],
  });
  if (!lowest) return { closed: true, quoted, autoAwarded: null };
  return { closed: true, quoted, autoAwarded: await awardInTx(tx, trip.id, lowest.id, null, now) };
}

/** After closeRoundIfDone, outside the transaction: audit, then tell the shipper (and carriers on an auto-award). */
export async function afterRoundClosed(tripId: string, r: RoundResult, meta?: AuditMeta) {
  if (!r.closed) return;
  const audit = auditWith(meta);
  const t = await prisma.trip.findUnique({
    where: { id: tripId },
    include: { pickupAddress: true, dropAddress: true, lane: true },
  });
  if (!t) return;
  const lane = laneOf(t);
  if (r.autoAwarded) {
    const a = r.autoAwarded;
    await audit(
      'tender-agent',
      'AWARDED',
      {
        carrier: a.carrier,
        amount: a.amount,
        contract: a.isContract,
        auto: true,
        withdrawn: a.withdrawnNames,
        lost: a.lostNames,
      },
      { tripId },
    );
    await notifyShipper(t.shipperId, {
      kind: 'AUTO_AWARDED',
      tripId,
      title: `${a.carrier} was awarded ${t.number} (${lane}) at ${inr(a.amount)}`,
      body: 'Lowest quote within your budget.',
    });
    await notifyAwardOutcome(tripId, a);
  } else if (r.quoted > 0) {
    await audit('tender-agent', 'QUOTES_CLOSED', { quoted: r.quoted }, { tripId });
    await notifyShipper(t.shipperId, {
      kind: 'QUOTES_RECEIVED',
      tripId,
      title: `${r.quoted} ${r.quoted === 1 ? 'quote' : 'quotes'} received for ${t.number} (${lane})`,
      body: 'Compare and award.',
    });
  } else {
    const carriers = await prisma.quote.count({ where: { tripId } });
    await audit('tender-agent', 'OFFERS_EXHAUSTED', { carriers }, { tripId });
    const broadcast = t.sourcingMode === 'BROADCAST';
    await notifyShipper(t.shipperId, {
      kind: 'OFFERS_EXHAUSTED',
      tripId,
      title: `${broadcast ? 'No quotes' : 'No carrier accepted'} for ${t.number} (${lane})`,
      body: broadcast
        ? 'Broadcast again or cancel the shipment.'
        : 'Broadcast now to more carriers or cancel the shipment.',
    });
  }
}

/** Waterfall: audit and tell the next carrier (or the shipper when the line is exhausted). */
async function afterAdvance(
  tripId: string,
  result: Awaited<ReturnType<typeof offerNext>>,
  offered: number,
  meta?: AuditMeta,
) {
  const audit = auditWith(meta);
  if (result.offeredTo) {
    const o = result.offeredTo;
    await audit(
      'tender-agent',
      'OFFER_SENT',
      { carrier: o.carrier, amount: o.amount, sequence: o.sequence, of: o.of },
      { tripId },
    );
    await notifyOfferToCarrier(tripId, o.carrierId);
  } else {
    await audit('tender-agent', 'OFFERS_EXHAUSTED', { carriers: offered }, { tripId });
    const t = await prisma.trip.findUnique({
      where: { id: tripId },
      include: { pickupAddress: true, dropAddress: true, lane: true },
    });
    if (t) {
      await notifyShipper(t.shipperId, {
        kind: 'OFFERS_EXHAUSTED',
        tripId,
        title: `No carrier accepted ${t.number} (${laneOf(t)})`,
        body: 'Send again or cancel the shipment.',
      });
    }
  }
}

/**
 * Carrier accepts the offer at the contract rate on its Quote row (the amount never comes from the
 * caller) and the trip is awarded at once. CONTRACT mode: one carrier (older trips: any
 * other open carrier is WITHDRAWN and told). BROADCAST trips use carrier-quote.acceptContractRate instead (the
 * acceptance is a QUOTED price, not an award). No shipper approval; the shipper is notified.
 */
export async function acceptOfferTx(db: Db, tripId: string, carrierId: string, userId: string): Promise<After> {
  const now = new Date();
  await lockOpenTrip(db, tripId, now);
  const quote = await openOffer(db, tripId, carrierId);
  if (quote.trip.sourcingMode === 'BROADCAST')
    throw new HttpError(409, 'USE_QUOTE', 'This shipment takes quotes: send your rate instead.');
  if (quote.amount == null) throw OFFER_CLOSED();
  if (quote.trip.sourcingMode === 'CONTRACT') {
    const route = await db.trip.findUniqueOrThrow({
      where: { id: tripId },
      select: {
        shipperId: true,
        pickupDate: true,
        truckType: true,
        bodyType: true,
        pickupAddress: { select: { city: true } },
        dropAddress: { select: { city: true } },
      },
    });
    await assertCapacityTx(db, route, carrierId);
  }
  const trip = await db.trip.updateMany({
    where: { id: tripId, status: 'QUOTES_REQUESTED', carrierId: null, cancelledAt: null },
    data: {
      status: 'AWARDED',
      carrierId,
      awardedAmount: quote.amount,
      awardedAt: now,
      awardedById: userId,
      quotesClosedAt: now,
    },
  });
  if (trip.count === 0) throw OFFER_CLOSED();
  const upd = await db.quote.updateMany({
    where: { id: quote.id, status: 'REQUESTED' },
    data: { status: 'AWARDED', isWinner: true, respondedById: userId, quotedAt: now },
  });
  if (upd.count === 0) throw OFFER_CLOSED(); // rolls the trip update back
  const others = await db.quote.findMany({
    where: { tripId, id: { not: quote.id }, status: { in: ['QUEUED', 'REQUESTED'] } },
    select: { carrierId: true, carrier: { select: { name: true } } },
  });
  await db.quote.updateMany({
    where: { tripId, id: { not: quote.id }, status: { in: ['QUEUED', 'REQUESTED'] } },
    data: { status: 'WITHDRAWN' },
  });
  await db.approval.updateMany({
    where: { tripId, kind: 'AWARD', status: 'PENDING' },
    data: { status: 'REJECTED', reason: 'Awarded on carrier acceptance', decidedAt: now },
  });
  const t = await db.trip.findUniqueOrThrow({
    where: { id: tripId },
    include: { pickupAddress: true, dropAddress: true, lane: true },
  });
  const amount = toNumber(quote.amount)!;
  await notifyShipper(
    quote.trip.shipperId,
    {
      kind: 'OFFER_ACCEPTED',
      tripId,
      title: `${quote.carrier.name} accepted ${t.number} (${laneOf(t)}) at ${inr(amount)}`,
      body: 'Awarded at the contract rate.',
    },
    db,
  );
  const carrier = quote.carrier.name;
  const withdrawnNames = others.map((o) => o.carrier.name);
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(userId, 'OFFER_ACCEPTED', { carrier, amount }, { tripId });
    await audit(userId, 'AWARDED', { carrier, amount, withdrawn: withdrawnNames, lost: [] }, { tripId });
    for (const o of others)
      await notifyCarrier(o.carrierId, {
        kind: 'OFFER_WITHDRAWN',
        tripId,
        title: `Offer for ${t.number} withdrawn: another carrier accepted first`,
      });
  };
}

export const acceptOffer = (tripId: string, carrierId: string, userId: string): Promise<void> =>
  inTx((db) => acceptOfferTx(db, tripId, carrierId, userId));

/** Carrier passes; the offer moves to the next carrier, or the request closes. */
export async function declineOfferTx(
  db: Db,
  tripId: string,
  carrierId: string,
  userId: string,
  reason?: string,
): Promise<After> {
  const now = new Date();
  const text = reason?.trim() ? reason.trim().slice(0, 200) : null;
  const trip = await db.trip.findUnique({ where: { id: tripId }, select: { shipperId: true } });
  const hours = trip ? (await getPolicy(trip.shipperId)).quoteWindowHours : 4;
  await lockOpenTrip(db, tripId, now);
  const quote = await openOffer(db, tripId, carrierId);
  const upd = await db.quote.updateMany({
    where: { id: quote.id, status: 'REQUESTED' },
    data: { status: 'DECLINED', respondedById: userId, declineReason: text, quotedAt: now },
  });
  if (upd.count === 0) throw OFFER_CLOSED();
  const carrier = quote.carrier.name;
  const mode = quote.trip.sourcingMode;
  // Waterfall moves the offer to the next carrier; the new modes close the round once nobody is left to answer.
  const next = mode ? null : await offerNext(db, tripId, hours, now);
  const round = mode ? await closeRoundIfDone(db, { id: tripId, sourcingMode: mode }, now) : null;
  const total = await db.quote.count({ where: { tripId } });
  return async (meta) => {
    await auditWith(meta)(userId, 'OFFER_DECLINED', { carrier, reason: text }, { tripId, reason: text ?? undefined });
    await tellShipper(quote.trip.shipperId, {
      kind: NOTICE.OFFER_PASSED,
      tripId,
      title: `${carrier} passed on ${quote.trip.number}`,
      body: text ?? undefined,
    });
    if (round) await afterRoundClosed(tripId, round, meta);
    else if (next) await afterAdvance(tripId, next, total, meta);
  };
}

export const declineOffer = (tripId: string, carrierId: string, userId: string, reason?: string): Promise<void> =>
  inTx((db) => declineOfferTx(db, tripId, carrierId, userId, reason));

/** Marks offers whose deadline has passed EXPIRED and moves each trip on. Returns how many expired. */
export async function expireOffers(now: Date = new Date()): Promise<number> {
  const due = await prisma.quote.findMany({
    where: {
      status: 'REQUESTED',
      respondBy: { lt: now },
      trip: { status: 'QUOTES_REQUESTED', cancelledAt: null, carrierId: null },
    },
    include: { carrier: { select: { name: true } }, trip: { select: { shipperId: true, sourcingMode: true } } },
    orderBy: { respondBy: 'asc' },
  });
  let count = 0;
  for (const q of due) {
    const hours = (await getPolicy(q.trip.shipperId)).quoteWindowHours;
    const mode = q.trip.sourcingMode;
    let r;
    try {
      r = await prisma.$transaction(async (tx) => {
        await lockOpenTrip(tx, q.tripId, now);
        const upd = await tx.quote.updateMany({
          where: { id: q.id, status: 'REQUESTED', respondBy: { lt: now } },
          data: { status: 'EXPIRED' },
        });
        if (upd.count === 0) return null;
        return {
          next: mode ? null : await offerNext(tx, q.tripId, hours, now),
          round: mode ? await closeRoundIfDone(tx, { id: q.tripId, sourcingMode: mode }, now) : null,
          total: await tx.quote.count({ where: { tripId: q.tripId } }),
        };
      });
    } catch (e) {
      if (e instanceof HttpError && e.code === 'OFFER_CLOSED') continue; // awarded or cancelled meanwhile
      throw e;
    }
    if (!r) continue;
    count++;
    await audit('tender-agent', 'OFFER_EXPIRED', { carrier: q.carrier.name }, { tripId: q.tripId });
    await notifyCarrier(q.carrierId, {
      kind: 'OFFER_EXPIRED',
      tripId: q.tripId,
      title: `Offer for ${await tripNumber(q.tripId)} closed: no answer in time`,
      body: mode ? 'The quote window has closed.' : 'The shipment moved to the next carrier.',
    });
    if (r.round) await afterRoundClosed(q.tripId, r.round);
    else if (r.next) await afterAdvance(q.tripId, r.next, r.total);
  }
  return count;
}

/** @deprecated Kept so older callers still compile; offers now advance through expireOffers. */
export async function syncTrip(_tripId?: string): Promise<void> {
  await expireOffers();
}

// ---------- award a quote (shipper) ----------

interface Actor {
  id: string;
  name: string;
}

function assertAwardable(q: { status: string; validUntil: Date | null }, now: Date) {
  if (q.status !== 'QUOTED') throw OFFER_CLOSED();
  if (q.validUntil && q.validUntil < now)
    throw new HttpError(
      409,
      'QUOTE_LAPSED',
      'This quote is no longer valid. Ask the carrier to quote again or choose another.',
    );
}

const awardPending = () =>
  new HttpError(409, 'AWARD_PENDING', 'An award for this shipment is already waiting for approval.');

/**
 * The shipper awards a QUOTED row on a BROADCAST trip, early or after the round closed. The amount
 * is the one on the Quote row. At or under the signed-in user's approval limit the award happens at
 * once and returns { pending: false, carrier, amount }. Above it (or with no limit) an AWARD approval is
 * created, the trip stays open and { pending: true, approvalId } is returned; approveAward finishes it.
 * 409 AWARD_PENDING while an approval is waiting; 409 OFFER_CLOSED; 409 QUOTE_LAPSED.
 * AUTO_LOWEST and contract first-accept never come through here (budget / pre-agreed rate).
 */
export async function awardQuote(
  tripId: string,
  shipperId: string,
  actor: Actor,
  quoteId: string,
  reason?: string | null,
) {
  const { after, ...result } = await prisma.$transaction((db) => awardQuoteTx(db, tripId, shipperId, actor, quoteId, reason));
  await after();
  return result;
}

/**
 * awardQuote's decision inside the caller's transaction (the screen and the assistant both use it): within the
 * user's approval limit the quote is awarded now, above it an AWARD approval is created. `after` sends the
 * audits and notifications once the transaction has committed.
 */
export async function awardQuoteTx(
  db: Db,
  tripId: string,
  shipperId: string,
  actor: Actor,
  quoteId: string,
  reason?: string | null,
): Promise<
  { after: After } & (
    | { pending: false; carrier: string; amount: number }
    | { pending: true; approvalId: string; carrier: string; amount: number }
  )
> {
  const trip = await loadTrip(tripId, shipperId, db);
  if (trip.sourcingMode !== 'BROADCAST')
    throw new HttpError(409, 'WRONG_MODE', 'Quotes can be awarded only on shipments sent for quotes.');
  const q = trip.quotes.find((x) => x.id === quoteId);
  if (!q) throw notFound('That quote no longer exists.');
  const now = new Date();
  assertAwardable(q, now);
  if (await db.approval.findFirst({ where: { tripId, kind: 'AWARD', status: 'PENDING' }, select: { id: true } }))
    throw awardPending();
  const amount = toNumber(q.amount)!;
  const user = await db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { approvalLimit: true } });
  const limit = toNumber(user.approvalLimit);
  if (limit != null && amount <= limit) {
    const r = await awardQuoteNowTx(db, tripId, actor, quoteId, reason);
    return { pending: false as const, carrier: r.carrier, amount: r.amount, after: r.after };
  }
  
  await lockOpenTrip(db, tripId, now);
  const row = await db.quote.findFirst({ where: { id: quoteId, tripId } });
  if (!row) throw notFound('That quote no longer exists.');
  assertAwardable(row, now);
  // Re-checked under the trip lock so two concurrent over-limit awards cannot both create an approval.
  if (await db.approval.findFirst({ where: { tripId, kind: 'AWARD', status: 'PENDING' }, select: { id: true } }))
    throw awardPending();
  const approval = await db.approval.create({
    data: {
      tripId,
      companyId: shipperId,
      kind: 'AWARD',
      payload: { quoteId, carrierId: q.carrierId, amount, requestedBy: actor.id, note: reason?.trim() || null },
    },
  });
  const after: After = async (meta) => {
    await auditWith(meta)(
      actor.id,
      'AWARD_REQUESTED',
      { carrier: q.carrier.name, amount, limit },
      { tripId, reason: reason?.trim() || undefined },
    );
    await notifyShipper(shipperId, {
      kind: 'AWARD_APPROVAL',
      tripId,
      title: `Approve awarding ${trip.number} to ${q.carrier.name} at ${inr(amount)}`,
      body: 'The amount is above the requester\'s approval limit.',
    });
  };
  return { pending: true as const, approvalId: approval.id, carrier: q.carrier.name, amount, after };
}

/**
 * Awards a QUOTED row now: locks the trip, re-checks it is still open, QUOTED and valid, and awards. With
 * `approval` the AWARD approval is marked APPROVED in the same transaction.
 */
export async function awardQuoteNowTx(
  db: Db,
  tripId: string,
  actor: Actor,
  quoteId: string,
  reason?: string | null,
  approval?: { id: string; requestedBy?: string },
) {
  const now = new Date();
  await lockOpenTrip(db, tripId, now);
  const q = await db.quote.findFirst({ where: { id: quoteId, tripId } });
  if (!q) throw notFound('That quote no longer exists.');
  assertAwardable(q, now);
  const info = await awardInTx(db, tripId, quoteId, actor.id, now);
  if (approval)
    await db.approval.updateMany({
      where: { id: approval.id, status: { in: ['PENDING', 'REJECTED'] } },
      data: { status: 'APPROVED', approverId: actor.id, reason: null, decidedAt: now },
    });
  const after: After = async (meta) => {
    await auditWith(meta)(
      actor.id,
      'AWARDED',
      {
        carrier: info.carrier,
        amount: info.amount,
        contract: info.isContract,
        withdrawn: info.withdrawnNames,
        lost: info.lostNames,
        ...(approval ? { approvedAfterRequestBy: approval.requestedBy ?? null } : {}),
      },
      { tripId, reason: reason?.trim() || undefined },
    );
    await notifyAwardOutcome(tripId, info);
  };
  return { carrier: info.carrier, amount: info.amount, after };
}

export function awardQuoteNow(tripId: string, actor: Actor, quoteId: string, reason?: string | null) {
  return inTxValue((db) => awardQuoteNowTx(db, tripId, actor, quoteId, reason));
}

/**
 * Approver says yes to a pending AWARD: checks the approver's limit, then awards through awardQuoteNowTx
 * (re-checks open, QUOTED, validUntil). For a caller's own transaction; the screen path closes the
 * approval as REJECTED when the round has moved on (see closeLapsedAward).
 */
export async function approveAwardTx(
  db: Db,
  approval: { id: string; tripId: string | null; payload: unknown },
  actor: Actor,
): Promise<After> {
  const p = approval.payload as { quoteId: string; amount: number; requestedBy?: string };
  const u = await db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { approvalLimit: true } });
  const limit = toNumber(u.approvalLimit);
  if (limit == null) throw forbidden("Your role can't approve awards.");
  if (p.amount > limit) throw forbidden(`${inr(p.amount)} is above your approval limit of ${inr(limit)}.`);
  const r = await awardQuoteNowTx(db, approval.tripId!, actor, p.quoteId, null, {
    id: approval.id,
    requestedBy: p.requestedBy,
  });
  return r.after;
}

/**
 * After a failed award approval: when the award itself was refused (the round moved on, the quote lapsed
 * or is gone; not a limit refusal), the approval closes as REJECTED with that reason.
 */
export async function closeLapsedAward(approvalId: string, actor: Actor, e: unknown) {
  if (!(e instanceof HttpError) || e.status === 403) return;
  await prisma.approval.updateMany({
    where: { id: approvalId, kind: 'AWARD', status: 'PENDING' },
    data: { status: 'REJECTED', approverId: actor.id, reason: e.message, decidedAt: new Date() },
  });
}

/** Approver says no: the approval closes, the trip stays open and another quote can be chosen. */
export async function rejectAwardTx(
  db: Db,
  approval: { id: string; tripId: string | null; payload: unknown },
  actor: Actor,
  reason: string,
): Promise<After> {
  await db.approval.update({
    where: { id: approval.id },
    data: { status: 'REJECTED', approverId: actor.id, reason, decidedAt: new Date() },
  });
  const p = approval.payload as { amount?: number };
  return async (meta) => {
    await auditWith(meta)(
      actor.id,
      'AWARD_REJECTED',
      { amount: p.amount ?? null },
      { tripId: approval.tripId!, reason },
    );
  };
}

// ---------- broadcast now ----------

/**
 * Sends the load to every eligible carrier (contract carriers plus the lane's), asking for quotes
 * by a new deadline. Allowed when a CONTRACT trip closed with no winner, or a BROADCAST trip closed
 * with no prices. Rows EXPIRED or WITHDRAWN are reopened (their previous status is written to the
 * audit trail); DECLINED rows are left alone (that carrier said no); new carriers get new rows.
 * Contract carriers keep their contract amount and can Accept at it; the rest quote.
 */
export function broadcastNow(tripId: string, shipperId: string, actor: Actor, hours?: number) {
  return inTxValue((db) => broadcastNowTx(db, tripId, shipperId, actor, hours));
}

/** broadcastNow inside the caller's transaction (the screen and the assistant both use it); `after` audits and notifies once committed. */
export async function broadcastNowTx(db: Db, tripId: string, shipperId: string, actor: Actor, hours?: number) {
  const trip = await loadTrip(tripId, shipperId, db);
  if (trip.sourcingMode == null)
    throw new HttpError(409, 'WRONG_MODE', 'This shipment is offered one carrier at a time: use Send again.');
  const origin = trip.pickupAddress?.city ?? trip.lane?.origin ?? '';
  const destination = trip.dropAddress?.city ?? trip.lane?.destination ?? '';
  const day = (trip.pickupDate ?? new Date()).toISOString().slice(0, 10);
  const eligible = await broadcastEligible(shipperId, origin, destination, trip.truckType ?? '', day);
  if (!eligible.count)
    throw new HttpError(
      400,
      'NO_CARRIERS',
      `No carriers to ask for ${origin} → ${destination}, ${trip.truckType ?? ''}.${eligible.notJoined ? ` ${eligible.notJoined} have not joined DigitRell yet.` : ''}`,
    );
  // Only carriers with a free truck and driver on the pickup day are asked.
  const weight = trip.weightKg != null ? Number(trip.weightKg) / 1000 : null;
  const held = loadWindow(trip).end;
  const open = (await freeCarriers(shipperId, eligible.carriers.map((c) => c.carrierId), trip.truckType ?? '', weight)).on(day, () => held);
  eligible.carriers = eligible.carriers.filter((c) => open.has(c.carrierId));
  eligible.count = eligible.carriers.length;
  eligible.contractCount = eligible.carriers.filter((c) => c.rateCardLineId).length;
  if (!eligible.count)
    throw new HttpError(
      409,
      'NO_FREE_CARRIER',
      held - Date.parse(day) / DAY_MS > DEFAULT_TRIP_DAYS
        ? `No carrier has a free ${trip.truckType ?? 'truck'} and driver from ${dayLabel(day)} to ${dayLabel(addDays(day, held - Date.parse(day) / DAY_MS))}, the expected delivery date. Change the expected delivery or pickup date.`
        : `No carrier has a free ${trip.truckType ?? 'truck'} and driver on ${dayLabel(day)}. Change the pickup date to one when a carrier is free.`,
    );
  const windowHours = hours ?? (await getPolicy(shipperId)).quoteWindowHours;
  const now = new Date();
  const respondBy = new Date(now.getTime() + windowHours * 3600_000);
  const result = await (async (tx: Db) => {
    await lockOpenTrip(tx, tripId, now);
    const t = await tx.trip.findUniqueOrThrow({ where: { id: tripId } });
    if (!(t.status === 'QUOTES_REQUESTED' && t.quotesClosedAt != null))
      throw new HttpError(
        409,
        'NOT_CLOSED',
        'Broadcast is possible once every carrier has answered or the time is up, and no quote has come in.',
      );
    const existing = await tx.quote.findMany({ where: { tripId } });
    const byCarrier = new Map(existing.map((q) => [q.carrierId, q]));
    let seq = existing.reduce((m, q) => Math.max(m, q.sequence ?? 0), 0);
    const reopened: { carrier: string; from: string }[] = [];
    const added: string[] = [];
    const asked: string[] = [];
    for (const c of eligible.carriers) {
      const amount = c.rate != null ? new Prisma.Decimal(c.rate) : null;
      const row = byCarrier.get(c.carrierId);
      if (row) {
        if (row.status !== 'EXPIRED' && row.status !== 'WITHDRAWN') continue; // DECLINED stays declined
        const upd = await tx.quote.updateMany({
          where: { id: row.id, status: row.status },
          data: {
            status: 'REQUESTED',
            amount,
            rateCardLineId: c.rateCardLineId,
            offeredAt: now,
            respondBy,
            quotedAt: null,
            respondedById: null,
            declineReason: null,
            isWinner: false,
            // A counter offer from the earlier round does not carry over.
            counterFreight: null,
            additionalCharges: null,
            counterReason: null,
          },
        });
        if (upd.count === 1) {
          reopened.push({ carrier: c.carrierName, from: row.status });
          asked.push(c.carrierId);
        }
      } else {
        seq += 1;
        await tx.quote.create({
          data: {
            tripId,
            carrierId: c.carrierId,
            amount,
            rateCardLineId: c.rateCardLineId,
            sequence: seq,
            status: 'REQUESTED',
            offeredAt: now,
            respondBy,
          },
        });
        added.push(c.carrierName);
        asked.push(c.carrierId);
      }
    }
    if (!asked.length)
      throw new HttpError(409, 'NO_NEW_CARRIERS', 'Every eligible carrier has already passed on this shipment.');
    await tx.trip.update({
      where: { id: tripId },
      data: { sourcingMode: 'BROADCAST', status: 'QUOTES_REQUESTED', quotesClosedAt: null, quoteDeadline: respondBy },
    });
    return { reopened, added, asked, previousMode: t.sourcingMode };
  })(db);
  const after: After = async (meta) => {
    await auditWith(meta)(
      actor.id,
      'BROADCAST_SENT',
      {
        from: result.previousMode,
        carriers: result.asked.length,
        reopened: result.reopened,
        added: result.added,
        notJoined: eligible.notJoined,
        hours: windowHours,
      },
      { tripId },
    );
    for (const id of result.asked) await notifyOfferToCarrier(tripId, id);
  };
  return { carriers: result.asked.length, quoteDeadline: respondBy, notJoined: eligible.notJoined, after };
}

// ---------- restart (waterfall only) ----------

const useBroadcast = () =>
  new HttpError(409, 'USE_BROADCAST', 'Offers cannot be sent again one by one on this shipment. Use Broadcast now.');

/**
 * Waterfall only. Throws NO_CONTRACT_RATE if the trip has no candidate for `pickupDay`; otherwise
 * replaces the offer list from the lowest carrier. Prices are re-read from the current rate cards.
 * Trips in a sourcing mode use broadcastNow instead (409 USE_BROADCAST). `after` sends the audit and
 * the first carrier's notification once committed.
 */
export async function restartOffers(
  db: Db,
  trip: TripFull,
  pickupDay: string,
): Promise<{ candidates: Candidate[]; respondBy: Date; after: After }> {
  if (trip.sourcingMode != null) throw useBroadcast();
  const origin = trip.pickupAddress?.city ?? trip.lane?.origin ?? '';
  const destination = trip.dropAddress?.city ?? trip.lane?.destination ?? '';
  const candidates = await offerCandidates(trip.shipperId, origin, destination, trip.truckType ?? '', pickupDay);
  if (!candidates.length) throw noContractRate(origin, destination, trip.truckType ?? '');
  const policy = await getPolicy(trip.shipperId);
  const { rows, respondBy } = offerRows(candidates, policy.quoteWindowHours);
  await db.approval.updateMany({
    where: { tripId: trip.id, kind: 'AWARD', status: 'PENDING' },
    data: { status: 'REJECTED', reason: 'Offers restarted', decidedAt: new Date() },
  });
  await db.quote.deleteMany({ where: { tripId: trip.id } });
  // Carriers asked earlier go back in the queue and cannot open the shipment: their old offer notices lead nowhere.
  await db.notification.deleteMany({
    where: { tripId: trip.id, companyId: { not: trip.shipperId }, kind: { in: ['LOAD_OFFER', 'OFFER_EXTENDED'] } },
  });
  await db.quote.createMany({ data: rows.map((r) => ({ ...r, tripId: trip.id })) });
  await db.trip.update({
    where: { id: trip.id },
    data: { status: 'QUOTES_REQUESTED', quotesClosedAt: null, quoteDeadline: respondBy },
  });
  return {
    candidates,
    respondBy,
    after: async (meta) => {
      await auditWith(meta)(
        'tender-agent',
        'OFFER_SENT',
        { carrier: candidates[0].carrierName, amount: candidates[0].rate, sequence: 1, of: candidates.length },
        { tripId: trip.id },
      );
      await notifyOfferToCarrier(trip.id, candidates[0].carrierId);
    },
  };
}

export async function rebuildOffers(
  trip: TripFull,
  pickupDay: string,
): Promise<{ candidates: Candidate[]; respondBy: Date }> {
  return inTxValue((db) => restartOffers(db, trip, pickupDay)) as Promise<{ candidates: Candidate[]; respondBy: Date }>;
}

/** Offers can be sent again once every carrier has passed or not answered; the state change, for a caller's own transaction. */
export async function sendAgainTx(db: Db, tripId: string, shipperId: string, actor: Actor) {
  const trip = await loadTrip(tripId, shipperId, db);
  if (trip.sourcingMode != null) throw useBroadcast();
  if (trip.status !== 'QUOTES_REQUESTED' || !trip.quotesClosedAt)
    throw new HttpError(409, 'NOT_CLOSED', 'Offers can be sent again once every carrier has passed or not answered.');
  const day = (trip.pickupDate ?? new Date()).toISOString().slice(0, 10);
  const r = await restartOffers(db, trip, day);
  return {
    offeredTo: r.candidates[0].carrierName,
    amount: r.candidates[0].rate,
    carriers: r.candidates.length,
    respondBy: r.respondBy,
    after: async (meta?: AuditMeta) => {
      await r.after(meta);
      await auditWith(meta)(
        actor.id,
        'OFFERS_RESTARTED',
        { carriers: r.candidates.length, first: r.candidates[0].carrierName, amount: r.candidates[0].rate },
        { tripId: trip.id },
      );
    },
  };
}

/** Shipper restarts the offers from the lowest carrier after "No carrier accepted" (waterfall trips only). */
export function sendAgain(tripId: string, shipperId: string, actor: Actor) {
  return inTxValue((db) => sendAgainTx(db, tripId, shipperId, actor));
}
