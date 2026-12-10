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
