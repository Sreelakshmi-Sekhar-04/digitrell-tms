import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { conflict, notFound } from '../../errors/http-error';
import { notifyCarrier } from '../notifications/notification.service';
import { HOUR_MS } from './trip-health';

/** One reminder per shipment per hour, so a carrier is never spammed from the insights page. */
const REMIND_GAP_MS = HOUR_MS;
const REMINDABLE = ['AWARDED', 'SOURCING_TRUCK', 'TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT'];

/**
 * "Remind carrier" from an insight: a bell notification to the carrier company that holds this shipment, plus an
 * audit entry. Changes no trip status and no money. Scoped to the caller's own shipments.
 */
export async function remindCarrier(shipperId: string, tripId: string, actor: { id: string; name: string }) {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, shipperId },
    select: { id: true, number: true, status: true, carrierId: true },
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  if (!trip.carrierId || !REMINDABLE.includes(trip.status))
    throw conflict('This shipment has no carrier to remind right now.');

  const last = await prisma.auditLog.findFirst({
    where: { tripId, action: 'CARRIER_REMINDED', createdAt: { gte: new Date(Date.now() - REMIND_GAP_MS) } },
    select: { id: true },
  });
  if (last) throw conflict('The carrier was already reminded in the last hour.');

  await notifyCarrier(trip.carrierId, {
    kind: 'SHIPPER_REMINDER',
    tripId,
    title: `Reminder from the shipper: ${trip.number}`,
    body: 'Please send a status update or location for this shipment.',
  });
  await audit(actor.name, 'CARRIER_REMINDED', { by: actor.id }, { tripId });
  return { ok: true as const };
}

// ---------- Rate requests ----------

/** What the shipper is asking a carrier for. All three are messages: no rate, award or money changes. */
export type RateRequestKind = 'RENEWAL' | 'REVIEW' | 'CONTRACT';
export const RATE_REQUEST_KINDS: readonly RateRequestKind[] = ['RENEWAL', 'REVIEW', 'CONTRACT'];

const RATE_REQUEST_COPY: Record<RateRequestKind, (shipper: string) => { title: string; body: string }> = {
  RENEWAL: (s) => ({
    title: `${s} asks you to renew your rate card`,
    body: 'Your rate card with this shipper ends soon. Please send updated rates so contract pricing carries on.',
  }),
  REVIEW: (s) => ({
    title: `${s} asks for a rate review`,
    body: 'Freight on your lanes is running above this shipper\'s budget. Please send your best rates.',
  }),
  CONTRACT: (s) => ({
    title: `${s} asks for contract rates`,
    body: 'This shipper books many loads at quoted (spot) rates. Please send contract rates for your regular lanes.',
  }),
};

const REQUEST_GAP_MS = 24 * HOUR_MS;

/**
 * "Ask for a rate card renewal / rate review / contract rates" from an insight: a bell notification to the carrier
 * plus an audit entry. Only for a carrier on the caller's own list; a renewal also needs an existing rate card.
 * One request per carrier per kind per day. Role (Head - Logistics, who owns rate cards) is checked in the route.
 */
export async function requestRates(
  shipperId: string,
  carrierId: string,
  kind: RateRequestKind,
  actor: { id: string; name: string },
) {
  const listed = await prisma.shipperCarrier.findUnique({
    where: { shipperId_carrierId: { shipperId, carrierId } },
    select: { isActive: true, carrier: { select: { name: true } } },
  });
  if (!listed) throw notFound('That carrier is not in your carrier list.');
  if (!listed.isActive) throw conflict('That carrier is inactive.');
  if (kind === 'RENEWAL') {
    const card = await prisma.rateCard.findUnique({
      where: { shipperId_carrierId: { shipperId, carrierId } },
      select: { id: true },
    });
    if (!card) throw conflict('This carrier has no rate card to renew.');
  }
  const last = await prisma.auditLog.findFirst({
    where: {
      action: 'RATE_REQUESTED',
      createdAt: { gte: new Date(Date.now() - REQUEST_GAP_MS) },
      AND: [
        { data: { path: ['shipperId'], equals: shipperId } },
        { data: { path: ['carrierId'], equals: carrierId } },
        { data: { path: ['kind'], equals: kind } },
      ],
    },
    select: { id: true },
  });
  if (last) throw conflict(`${listed.carrier.name} was already asked in the last 24 hours.`);

  const shipper = await prisma.company.findUnique({ where: { id: shipperId }, select: { name: true } });
  const copy = RATE_REQUEST_COPY[kind](shipper?.name ?? 'A shipper');
  await notifyCarrier(carrierId, { kind: 'RATE_REQUEST', title: copy.title, body: copy.body });
  await audit(actor.name, 'RATE_REQUESTED', { by: actor.id, shipperId, carrierId, kind });
  return { ok: true as const, carrier: listed.carrier.name };
}

// ---------- Ask the carrier for a reason ----------

const REASON_ASK_GAP_MS = 6 * HOUR_MS;

/** "Ask carrier for a reason": a bell notification to the trip's carrier plus audit; at most one per trip every 6 hours. */
export async function askCarrierReason(shipperId: string, tripId: string, actor: { id: string; name: string }) {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, shipperId },
    select: { id: true, number: true, status: true, carrierId: true },
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  if (!trip.carrierId || !REMINDABLE.includes(trip.status))
    throw conflict('This shipment has no carrier to ask right now.');
  const last = await prisma.auditLog.findFirst({
    where: { tripId, action: 'REASON_REQUESTED', createdAt: { gte: new Date(Date.now() - REASON_ASK_GAP_MS) } },
    select: { id: true },
  });
  if (last) throw conflict('The carrier was already asked for a reason in the last 6 hours.');
  await notifyCarrier(trip.carrierId, {
    kind: 'REASON_REQUEST',
    tripId,
    title: `Reason needed: ${trip.number}`,
    body: 'The shipper asks why this shipment is running late. Please add a reason.',
  });
  await audit(actor.name, 'REASON_REQUESTED', { by: actor.id }, { tripId });
  return { ok: true as const };
}
