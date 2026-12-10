import type { Consignee } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import type { Actor } from '../../types/auth.types';
import { Validator } from '../../validation/validator';
import { notifyUsers } from '../notifications/notification.service';

/**
 * Who receives a shipment (Consignee master). Set at booking, changed later from the shipment page with a reason.
 * Every change is audited with the old and new consignee, and the consignee logins concerned are told.
 */

/** After commit: tells a consignee login that a shipment is coming to them (no rates in the notice). */
const tellConsignee = async (c: Pick<Consignee, 'userId' | 'loginEnabled'> | null, tripId: string, title: string) => {
  if (c?.userId && c.loginEnabled) await notifyUsers([c.userId], { kind: 'CONSIGNEE_SHIPMENT', tripId, title });
};

export async function consigneeAssigned(tripId: string, c: Consignee, actorId: string) {
  const t = await prisma.trip.findUniqueOrThrow({ where: { id: tripId }, select: { number: true } });
  await audit(actorId, 'CONSIGNEE_ASSIGNED', { to: c.name, toId: c.id, code: c.code }, { tripId });
  await tellConsignee(c, tripId, `New shipment ${t.number} is booked to you`);
}

/** A consignee can be changed until the delivery is made or confirmed. */
const LOCKED = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED'];

export function parseConsigneeChange(body: Record<string, unknown>) {
  const v = new Validator(body);
  const consigneeId = v.text('consigneeId', 'the consignee', { max: 40 });
  const reason = v.text('reason', 'the reason for the change', { max: 200 });
  v.done();
  return { consigneeId, reason };
}

export async function changeConsignee(
  tripId: string,
  shipperId: string,
  by: Actor,
  d: { consigneeId: string | null; reason: string | null },
) {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, shipperId },
    include: { consignee: true, consigneeReceipt: true },
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  if (LOCKED.includes(trip.status) || trip.consigneeReceipt?.confirmedAt)
    throw new HttpError(409, 'WRONG_STATE', 'The consignee can be changed only before delivery.');
  if ((trip.consigneeId ?? null) === d.consigneeId) throw badRequest('That is already the consignee.', { consigneeId: 'That is already the consignee.' });
  const next = d.consigneeId ? await prisma.consignee.findFirst({ where: { id: d.consigneeId, companyId: shipperId, isActive: true } }) : null;
  if (d.consigneeId && !next) throw badRequest('Choose one of your active consignees.', { consigneeId: 'Choose one of your active consignees.' });
  if (trip.consigneeId && !d.reason) throw badRequest('Say why the consignee is changing.', { reason: 'Say why the consignee is changing.' });

  await prisma.$transaction(async (db) => {
    await db.trip.update({ where: { id: trip.id }, data: { consigneeId: next?.id ?? null } });
    // The old consignee's readiness note belongs to them; it is not carried to the new consignee.
    if (trip.consigneeReceipt) await db.consigneeReceipt.delete({ where: { tripId: trip.id } });
  });
  const prev = trip.consignee;
  await audit(
    by.id,
    prev ? 'CONSIGNEE_REASSIGNED' : 'CONSIGNEE_ASSIGNED',
    { from: prev?.name ?? null, fromId: prev?.id ?? null, to: next?.name ?? null, toId: next?.id ?? null, by: by.name },
    { tripId: trip.id, reason: d.reason ?? undefined },
  );
  await tellConsignee(prev, trip.id, `Shipment ${trip.number} is no longer addressed to you`);
  await tellConsignee(next, trip.id, `New shipment ${trip.number} is booked to you`);
}
