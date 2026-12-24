import { prisma } from '../../../lib/prisma';
import { Validator } from '../../../validation/validator';
import { findTripIdByNumber } from '../../trips/trip.service';

/** The company's trip id for the number the user gave; 404 with the service's message when it is not theirs. */
export async function tripIdByNumber(companyId: string, raw: unknown): Promise<string> {
  const v = new Validator({ number: raw });
  const number = v.text('number', 'the shipment number', { required: true, max: 40 });
  v.done();
  return findTripIdByNumber(companyId, number!);
}

/** Numbers of the company's trips with these ids, so a reply can link them. */
export const tripNumbers = (shipperId: string, ids: string[]) =>
  prisma.trip.findMany({ where: { shipperId, id: { in: ids } }, select: { id: true, number: true } });

/**
 * Names to hide from the model: users of the shipper's company and of the carrier companies it works
 * with (plus any carrier on this trip). Loaded by company id; only used to redact, never returned.
 */
export async function peopleNames(companyId: string, extraCarrierIds: string[] = []): Promise<string[]> {
  const links = await prisma.shipperCarrier.findMany({ where: { shipperId: companyId }, select: { carrierId: true } });
  const companyIds = [...new Set([companyId, ...links.map((l) => l.carrierId), ...extraCarrierIds])];
  const users = await prisma.user.findMany({ where: { companyId: { in: companyIds } }, select: { name: true } });
  return users.map((u) => u.name);
}
