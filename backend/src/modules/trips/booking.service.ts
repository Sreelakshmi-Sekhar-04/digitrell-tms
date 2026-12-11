import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Validator } from '../../validation/validator';
import { HttpError } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { truckTypeNames } from '../masters/vehicle-type.service';
import { istToday } from '../../utils/date.utils';
import { getPolicy } from '../policies/policy.service';
import { broadcastRows, contractRows, noContractRate, offerCandidates, offerRows } from '../tender/tender.service';
import { broadcastEligible, contractList, findLane, type BroadcastEligible } from '../tender/sourcing.service';
import { notifyOfferToCarrier } from '../notifications/notification.service';
import { toCarrierOptions, toLaneRef, toRecentBooking } from './booking.mapper';
import {
  checkPickupDate,
  parseBookingFields,
  parseReportingAt,
  parseSourcing,
  type BookingReadOptions,
} from './booking.validation';
import { materialSummary, toMaterialCreates } from './material.mapper';

/**
 * Validates a booking and finds who can carry it. The shipper types no price. With no sourcingMode
 * (older callers, bulk upload) every carrier with a valid contract line is a candidate, cheapest first,
 * offered one at a time. CONTRACT: the ticked carriers (carrierIds) are offered their contract rate at
 * once. BROADCAST: every eligible carrier is asked to quote.
 */
export async function readBooking(body: Record<string, unknown>, companyId: string, opts: BookingReadOptions = {}) {
  const v = new Validator(body);
  const f = parseBookingFields(v, body, opts);
  const { pickupAddressId, dropAddressId, pickupDate, truckType, materials, oversized, weight } = f;
  const policy = await getPolicy(companyId);
  const sourcing = opts.sourcing
    ? parseSourcing(v, body)
    : { sourcingMode: null, carrierIds: [] as string[], quoteWindowHours: null, budget: null };

  checkPickupDate(v, pickupDate);
  const reportingAt = parseReportingAt(v, f.reportingRaw);
  // Optional receiving party from the consignee master (the drop address stays the delivery location).
  const consigneeId = body.consigneeId ? String(body.consigneeId) : null;
  const contactId = body.consigneeContactId ? String(body.consigneeContactId) : null;
  const [pickup, drop, consignee] = await Promise.all([
    pickupAddressId ? prisma.address.findFirst({ where: { id: pickupAddressId, companyId, isActive: true } }) : null,
    dropAddressId ? prisma.address.findFirst({ where: { id: dropAddressId, companyId, isActive: true } }) : null,
    consigneeId
      ? prisma.consignee.findFirst({ where: { id: consigneeId, shipperId: companyId, isActive: true } })
      : null,
  ]);
  if (consigneeId && !consignee) v.fail('consigneeId', 'Choose one of your active consignees.');
  // The delivery location and the receiving contact must belong to the chosen consignee.
  if (drop?.consigneeId && consignee && drop.consigneeId !== consignee.id)
    v.fail('dropAddressId', 'This delivery location belongs to another consignee.');
  const contact =
    contactId && consignee
      ? await prisma.consigneeContact.findFirst({ where: { id: contactId, consigneeId: consignee.id, isActive: true } })
      : null;
  if (contactId && !contact) v.fail('consigneeContactId', "Choose one of this consignee's contacts.");
  if (pickupAddressId && (!pickup || pickup.kind === 'DROP'))
    v.fail('pickupAddressId', 'Choose a saved pickup address.');
  if (dropAddressId && (!drop || drop.kind === 'PICKUP')) v.fail('dropAddressId', 'Choose a saved drop address.');
  if (pickup && drop && pickup.id === drop.id) v.fail('dropAddressId', 'Drop must differ from pickup.');
  v.done();

  const mode = sourcing.sourcingMode;
  const budget = sourcing.budget;
  let candidates: Awaited<ReturnType<typeof offerCandidates>> = [];
  let chosen: Awaited<ReturnType<typeof contractList>> = [];
  let broadcast: BroadcastEligible | null = null;
  if (mode === 'CONTRACT') {
    const list = await contractList(companyId, pickup!.city, drop!.city, truckType!, pickupDate!, budget);
    if (!list.length) throw noContractRate(pickup!.city, drop!.city, truckType!);
    const ok = new Set(list.map((c) => c.id));
    if (sourcing.carrierIds.some((id) => !ok.has(id)))
      v.fail('carrierIds', 'A chosen carrier has no valid contract rate for this load. Refresh and choose again.');
    v.done();
    chosen = list.filter((c) => sourcing.carrierIds.includes(c.id));
  } else if (mode === 'BROADCAST') {
    broadcast = await broadcastEligible(companyId, pickup!.city, drop!.city, truckType!, pickupDate!);
    if (!broadcast.count)
      throw new HttpError(
        400,
        'NO_CARRIERS',
        `No carriers to ask for ${pickup!.city} → ${drop!.city}, ${truckType}.${broadcast.notJoined ? ` ${broadcast.notJoined} have not joined DigitRell yet.` : ''}`,
      );
  } else {
    candidates = await offerCandidates(companyId, pickup!.city, drop!.city, truckType!, pickupDate!);
    if (!candidates.length) throw noContractRate(pickup!.city, drop!.city, truckType!);
  }
  const lane = await findLane(companyId, pickup!.city, drop!.city, truckType!);
  return {
    pickup: pickup!,
    drop: drop!,
    lane,
    candidates,
    sourcingMode: mode,
    chosen,
    broadcast,
    budget,
    pickupDate: pickupDate!,
    truckType: truckType!,
    bodyType: f.bodyType,
    materials,
    oversized,
    weight,
    receiverContact: f.receiverContact,
    consignee: consignee ? { id: consignee.id, name: consignee.name, number: consignee.number } : null,
    consigneeContactId: contact?.id ?? null,
    reference: f.reference,
    notes: f.notes,
    reportingAt,
    deliveryOrderNo: f.deliveryOrderNo,
    respondHours: sourcing.quoteWindowHours ?? policy.quoteWindowHours,
  };
}

/** The query values of GET /lane-info, as sent by the form. */
export interface LaneInfoQuery {
  pickupAddressId: string;
  dropAddressId: string;
  truckType: string;
  pickupDate: string;
  budget?: string;
}

/**
 * While the form is filled in. `contract`: the carriers on contract for this pickup, drop, truck type
 * and day with rate, score, a recommendation and an over-budget flag. `broadcast`: how many carriers a
 * broadcast would reach, how many of those are on contract, and how many have not joined yet.
 * `ready: false` until the form has enough to look up; `noContractRate: true` when nobody has a valid line.
 */
export async function laneInfo(companyId: string, q: LaneInfoQuery) {
  const [pickup, drop] = await Promise.all([
    prisma.address.findFirst({ where: { id: q.pickupAddressId, companyId, isActive: true } }),
    prisma.address.findFirst({ where: { id: q.dropAddressId, companyId, isActive: true } }),
  ]);
  const truckType = q.truckType;
  if (!pickup || !drop || !truckTypeNames().includes(truckType))
    return {
      ready: false,
      lane: null,
      contract: { carriers: [] },
      broadcast: { count: 0, contractCount: 0, notJoined: 0 },
      noContractRate: false,
    };
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.pickupDate) ? q.pickupDate : istToday();
  const n = Number(String(q.budget ?? '').replace(/[,₹\s]/g, ''));
  const budget = q.budget && Number.isFinite(n) && n > 0 ? n : null;
  const [carriers, bc, lane] = await Promise.all([
    contractList(companyId, pickup.city, drop.city, truckType, day, budget),
    broadcastEligible(companyId, pickup.city, drop.city, truckType, day),
    findLane(companyId, pickup.city, drop.city, truckType),
  ]);
  return {
    ready: true,
    lane: toLaneRef(lane),
    route: { origin: pickup.city, destination: drop.city, truckType },
    contract: { carriers },
    broadcast: { count: bc.count, contractCount: bc.contractCount, notJoined: bc.notJoined },
    noContractRate: carriers.length === 0,
    message: carriers.length ? null : noContractRate(pickup.city, drop.city, truckType).message,
  };
}

/** A validated booking (from readBooking). */
export type ReadBooking = Awaited<ReturnType<typeof readBooking>>;

/** Over-budget warning for the carriers on offer: a warning only, never a block. */
function budgetWarnings(b: ReadBooking) {
  if (b.budget == null) return [];
  const rates =
    b.sourcingMode === 'CONTRACT'
      ? b.chosen.map((c) => ({ name: c.name, rate: c.rate }))
      : b.sourcingMode === 'BROADCAST'
        ? b.broadcast!.carriers.filter((c) => c.rate != null).map((c) => ({ name: c.carrierName, rate: c.rate! }))
        : b.candidates.map((c) => ({ name: c.carrierName, rate: c.rate }));
  const over = rates.filter((r) => r.rate > b.budget!).map((r) => r.name);
  return over.length ? [{ code: 'OVER_BUDGET', budget: b.budget, carriers: over }] : [];
}

const respondByOf = (hours: number) => new Date(Date.now() + hours * 3600_000);

/** Confirm step: shows exactly what will happen before anything is created. */
export async function previewBooking(companyId: string, body: Record<string, unknown>) {
  const b = await readBooking(body, companyId, { reportingRequired: true, sourcing: true });
  const base = {
    lane: b.lane ? { id: b.lane.id, origin: b.lane.origin, destination: b.lane.destination } : null,
    route: { origin: b.pickup.city, destination: b.drop.city, truckType: b.truckType },
    bodyType: b.bodyType,
    mode: b.sourcingMode,
    budget: b.budget,
    respondHours: b.respondHours,
    respondBy: respondByOf(b.respondHours),
    warnings: budgetWarnings(b),
  };
  if (b.sourcingMode === 'CONTRACT')
    return {
      ...base,
      offeredTo: b.chosen.map((c) => ({ id: c.id, name: c.name, rate: c.rate, transitDays: c.transitDays })),
    };
  if (b.sourcingMode === 'BROADCAST')
    return {
      ...base,
      broadcastCount: b.broadcast!.count,
      contractCount: b.broadcast!.contractCount,
      notJoined: b.broadcast!.notJoined,
    };
  const carriers = toCarrierOptions(b.candidates);
  return { ...base, carriers, offeredFirst: carriers[0] };
}

/**
 * Inserts the trip with its offers (waterfall line, ticked contract carriers, or broadcast). `db` lets a
 * caller do this inside its own transaction. Bulk upload is always the waterfall (sourcingMode null).
 */
export async function insertTrip(
  b: ReadBooking,
  user: { id: string; companyId: string },
  db: Prisma.TransactionClient = prisma,
) {
  const mode = b.sourcingMode;
  const { rows, respondBy } =
    mode === 'CONTRACT'
      ? contractRows(
          b.chosen.map((c) => ({ carrierId: c.id, rate: c.rate, rateCardLineId: c.rateCardLineId })),
          b.respondHours,
        )
      : mode === 'BROADCAST'
        ? broadcastRows(b.broadcast!.carriers, b.respondHours)
        : offerRows(b.candidates, b.respondHours);
  return db.trip.create({
    data: {
      shipperId: user.companyId,
      laneId: b.lane?.id ?? null,
      pickupAddressId: b.pickup.id,
      dropAddressId: b.drop.id,
      pickupDate: new Date(`${b.pickupDate}T00:00:00.000Z`),
      truckType: b.truckType,
      bodyType: b.bodyType,
      material: materialSummary(b.materials),
      oversized: b.oversized,
      materials: { create: toMaterialCreates(b.materials) },
      weightKg: new Prisma.Decimal(Math.round(b.weight * 1000)),
      receiverContact: b.receiverContact,
      consigneeId: b.consignee?.id ?? null,
      consigneeContactId: b.consigneeContactId,
      reference: b.reference,
      notes: b.notes,
      reportingAt: b.reportingAt,
      deliveryOrderNo: b.deliveryOrderNo,
      budget: b.budget != null ? new Prisma.Decimal(b.budget) : null,
      sourcingMode: mode,
      status: 'QUOTES_REQUESTED',
      quoteDeadline: respondBy,
      createdById: user.id,
      quotes: { create: rows },
    },
  });
}

/** After the trip exists: the audit entries and the notifications to the carriers asked. */
export async function recordNewTrip(
  trip: { id: string },
  b: ReadBooking,
  userId: string,
  channel = 'web',
  auditExtra: Record<string, string> = {},
) {
  const mode = b.sourcingMode;
  const warnings = budgetWarnings(b);
  await audit(
    userId,
    'BOOKED',
    {
      lane: `${b.pickup.city} → ${b.drop.city}`,
      channel,
      ...(mode ? { mode } : {}),
      ...(b.budget != null ? { budget: b.budget } : {}),
      ...(warnings.length ? { overBudget: warnings[0].carriers } : {}),
      ...auditExtra,
    },
    { tripId: trip.id },
  );
  if (b.consignee)
    await audit(
      userId,
      'CONSIGNEE_ASSIGNED',
      {
        to: b.consignee.name,
        toId: b.consignee.id,
        number: b.consignee.number,
        location: b.drop.name,
        ...(b.consigneeContactId ? { contactId: b.consigneeContactId } : {}),
      },
      { tripId: trip.id },
    );
  if (mode) {
    const names = mode === 'CONTRACT' ? b.chosen.map((c) => c.name) : b.broadcast!.carriers.map((c) => c.carrierName);
    await audit(
      'tender-agent',
      'QUOTES_REQUESTED',
      { mode, carriers: names, hours: b.respondHours },
      { tripId: trip.id },
    );
    const ids = mode === 'CONTRACT' ? b.chosen.map((c) => c.id) : b.broadcast!.carriers.map((c) => c.carrierId);
    for (const id of ids) await notifyOfferToCarrier(trip.id, id);
    return;
  }
  const first = b.candidates[0];
  await audit(
    'tender-agent',
    'OFFER_SENT',
    { carrier: first.carrierName, amount: first.rate, sequence: 1, of: b.candidates.length },
    { tripId: trip.id },
  );
  await notifyOfferToCarrier(trip.id, first.carrierId);
}

/**
 * Creates the trip with its offers, writes the audit entries and tells the carriers asked. Shared by
 * the booking form and bulk upload. `first` is the waterfall's first carrier (null in a sourcing mode).
 */
export async function createTrip(b: ReadBooking, user: { id: string; companyId: string }, channel = 'web') {
  const trip = await insertTrip(b, user);
  await recordNewTrip(trip, b, user.id, channel);
  return { trip, first: b.sourcingMode ? null : b.candidates[0] };
}

/**
 * Creates the booking. No mode: offered to the lowest contract rate first (one at a time). CONTRACT:
 * offered to the ticked carriers at their contract rates, first to accept wins. BROADCAST: every
 * eligible carrier is asked to quote.
 */
export async function createBooking(companyId: string, userId: string, body: Record<string, unknown>) {
  const b = await readBooking(body, companyId, { reportingRequired: true, sourcing: true });
  const { trip, first } = await createTrip(b, { id: userId, companyId });
  const common = {
    id: trip.id,
    number: trip.number,
    sourcingMode: trip.sourcingMode,
    quoteDeadline: trip.quoteDeadline,
  };
  if (b.sourcingMode === 'CONTRACT')
    return {
      trip: { ...common, offeredTo: b.chosen.map((c) => ({ id: c.id, name: c.name, rate: c.rate })) },
    };
  if (b.sourcingMode === 'BROADCAST')
    return { trip: { ...common, carriersInvited: b.broadcast!.count, notJoined: b.broadcast!.notJoined } };
  return {
    trip: {
      ...common,
      carriersInLine: b.candidates.length,
      offeredTo: { id: first!.carrierId, name: first!.carrierName, rate: first!.rate },
    },
  };
}

/** Last distinct shipments, for "Repeat a recent shipment". */
export async function recentBookings(companyId: string) {
  const trips = await prisma.trip.findMany({
    where: { shipperId: companyId, pickupAddress: { isActive: true }, dropAddress: { isActive: true } },
    include: { pickupAddress: true, dropAddress: true, materials: { orderBy: { position: 'asc' } } },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  const seen = new Set<string>();
  const recent = [];
  for (const t of trips) {
    const key = [t.pickupAddressId, t.dropAddressId, t.truckType, t.material, t.oversized, String(t.weightKg)].join(
      '|',
    );
    if (seen.has(key)) continue;
    seen.add(key);
    recent.push(toRecentBooking(t));
    if (recent.length === 3) break;
  }
  return { recent };
}
