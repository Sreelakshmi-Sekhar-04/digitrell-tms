import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Validator } from '../../validation/validator';
import { audit } from '../../lib/audit';
import { TRUCK_TYPES } from '../../constants/master.constants';
import { istToday } from '../../utils/date.utils';
import { getPolicy } from '../policies/policy.service';
import { noContractRate, offerCandidates, offerRows } from '../tender/tender.service';
import { notifyOfferToCarrier } from '../notifications/notification.service';
import { toCarrierOptions, toLaneRef, toRecentBooking } from './booking.mapper';
import { checkPickupDate, parseBookingFields, parseReportingAt } from './booking.validation';

const findLane = (companyId: string, origin: string, destination: string, truckType: string) =>
  prisma.lane.findFirst({
    where: {
      shipperId: companyId,
      isActive: true,
      truckType,
      origin: { equals: origin, mode: 'insensitive' },
      destination: { equals: destination, mode: 'insensitive' },
    },
  });

/**
 * Validates a booking and finds who can carry it. The shipper types no price: every carrier with a
 * valid contract line for the pickup city, drop city and truck type is a candidate, cheapest first.
 */
export async function readBooking(body: Record<string, unknown>, companyId: string) {
  const v = new Validator(body);
  const f = parseBookingFields(v, body);
  const { pickupAddressId, dropAddressId, pickupDate, truckType, material, weight } = f;
  const policy = await getPolicy(companyId);

  checkPickupDate(v, pickupDate);
  const reportingAt = parseReportingAt(v, f.reportingRaw);
  const [pickup, drop] = await Promise.all([
    pickupAddressId ? prisma.address.findFirst({ where: { id: pickupAddressId, companyId, isActive: true } }) : null,
    dropAddressId ? prisma.address.findFirst({ where: { id: dropAddressId, companyId, isActive: true } }) : null,
  ]);
  if (pickupAddressId && (!pickup || pickup.kind === 'DROP'))
    v.fail('pickupAddressId', 'Choose a saved pickup address.');
  if (dropAddressId && (!drop || drop.kind === 'PICKUP')) v.fail('dropAddressId', 'Choose a saved drop address.');
  if (pickup && drop && pickup.id === drop.id) v.fail('dropAddressId', 'Drop must differ from pickup.');
  v.done();

  const candidates = await offerCandidates(companyId, pickup!.city, drop!.city, truckType!, pickupDate!);
  if (!candidates.length) throw noContractRate(pickup!.city, drop!.city, truckType!);
  const lane = await findLane(companyId, pickup!.city, drop!.city, truckType!);
  return {
    pickup: pickup!,
    drop: drop!,
    lane,
    candidates,
    pickupDate: pickupDate!,
    truckType: truckType!,
    material: material!,
    weight,
    receiverContact: f.receiverContact,
    reference: f.reference,
    notes: f.notes,
    reportingAt,
    deliveryOrderNo: f.deliveryOrderNo,
    respondHours: policy.quoteWindowHours,
  };
}

/** The query values of GET /lane-info, as sent by the form. */
export interface LaneInfoQuery {
  pickupAddressId: string;
  dropAddressId: string;
  truckType: string;
  pickupDate: string;
}

/**
 * While the form is filled in: the carriers on contract for this pickup, drop and truck type, in
 * the order they will be offered the load, with their rates. `ready: false` until the form has
 * enough to look up; `noContractRate: true` when nobody has a valid contract line.
 */
export async function laneInfo(companyId: string, q: LaneInfoQuery) {
  const [pickup, drop] = await Promise.all([
    prisma.address.findFirst({ where: { id: q.pickupAddressId, companyId, isActive: true } }),
    prisma.address.findFirst({ where: { id: q.dropAddressId, companyId, isActive: true } }),
  ]);
  const truckType = q.truckType;
  if (!pickup || !drop || !(TRUCK_TYPES as readonly string[]).includes(truckType))
    return { ready: false, lane: null, carriers: [] };
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.pickupDate) ? q.pickupDate : istToday();
  const candidates = await offerCandidates(companyId, pickup.city, drop.city, truckType, day);
  const lane = await findLane(companyId, pickup.city, drop.city, truckType);
  return {
    ready: true,
    lane: toLaneRef(lane),
    route: { origin: pickup.city, destination: drop.city, truckType },
    carriers: toCarrierOptions(candidates),
    noContractRate: candidates.length === 0,
    message: candidates.length ? null : noContractRate(pickup.city, drop.city, truckType).message,
  };
}

/** Confirm step: shows exactly what will happen before anything is created. */
export async function previewBooking(companyId: string, body: Record<string, unknown>) {
  const b = await readBooking(body, companyId);
  const carriers = toCarrierOptions(b.candidates);
  return {
    lane: b.lane ? { id: b.lane.id, origin: b.lane.origin, destination: b.lane.destination } : null,
    route: { origin: b.pickup.city, destination: b.drop.city, truckType: b.truckType },
    carriers,
    offeredFirst: carriers[0],
    respondHours: b.respondHours,
    respondBy: new Date(Date.now() + b.respondHours * 3600_000),
  };
}

/** A validated booking (from readBooking). */
export type ReadBooking = Awaited<ReturnType<typeof readBooking>>;

/** Inserts the trip with its ordered offers. `db` lets a caller do this inside its own transaction. */
export async function insertTrip(
  b: ReadBooking,
  user: { id: string; companyId: string },
  db: Prisma.TransactionClient = prisma,
) {
  const { rows, respondBy } = offerRows(b.candidates, b.respondHours);
  return db.trip.create({
    data: {
      shipperId: user.companyId,
      laneId: b.lane?.id ?? null,
      pickupAddressId: b.pickup.id,
      dropAddressId: b.drop.id,
      pickupDate: new Date(`${b.pickupDate}T00:00:00.000Z`),
      truckType: b.truckType,
      material: b.material,
      weightKg: new Prisma.Decimal(Math.round(b.weight * 1000)),
      receiverContact: b.receiverContact,
      reference: b.reference,
      notes: b.notes,
      reportingAt: b.reportingAt,
      deliveryOrderNo: b.deliveryOrderNo,
      status: 'QUOTES_REQUESTED',
      quoteDeadline: respondBy,
      createdById: user.id,
      quotes: { create: rows },
    },
  });
}

/** After the trip exists: both audit entries and the first carrier's notification. */
export async function recordNewTrip(
  trip: { id: string },
  b: ReadBooking,
  userId: string,
  channel = 'web',
  auditExtra: Record<string, string> = {},
) {
  const first = b.candidates[0];
  await audit(
    userId,
    'BOOKED',
    { lane: `${b.pickup.city} → ${b.drop.city}`, channel, ...auditExtra },
    { tripId: trip.id },
  );
  await audit(
    'tender-agent',
    'OFFER_SENT',
    { carrier: first.carrierName, amount: first.rate, sequence: 1, of: b.candidates.length },
    { tripId: trip.id },
  );
  await notifyOfferToCarrier(trip.id, first.carrierId);
}

/**
 * Creates the trip with its ordered offers, writes both audit entries and tells the first carrier.
 * Shared by the booking form and bulk upload.
 */
export async function createTrip(b: ReadBooking, user: { id: string; companyId: string }, channel = 'web') {
  const trip = await insertTrip(b, user);
  await recordNewTrip(trip, b, user.id, channel);
  return { trip, first: b.candidates[0] };
}

/** Creates the booking and offers the load to the carrier with the lowest contract rate. */
export async function createBooking(companyId: string, userId: string, body: Record<string, unknown>) {
  const b = await readBooking(body, companyId);
  const { trip, first } = await createTrip(b, { id: userId, companyId });
  return {
    trip: {
      id: trip.id,
      number: trip.number,
      quoteDeadline: trip.quoteDeadline,
      carriersInLine: b.candidates.length,
      offeredTo: { id: first.carrierId, name: first.carrierName, rate: first.rate },
    },
  };
}

/** Last distinct bookings, for "Repeat a recent booking". */
export async function recentBookings(companyId: string) {
  const trips = await prisma.trip.findMany({
    where: { shipperId: companyId, pickupAddress: { isActive: true }, dropAddress: { isActive: true } },
    include: { pickupAddress: true, dropAddress: true },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  const seen = new Set<string>();
  const recent = [];
  for (const t of trips) {
    const key = [t.pickupAddressId, t.dropAddressId, t.truckType, t.material, String(t.weightKg)].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    recent.push(toRecentBooking(t));
    if (recent.length === 3) break;
  }
  return { recent };
}
