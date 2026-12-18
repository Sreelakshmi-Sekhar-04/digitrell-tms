import { createHash } from 'crypto';
import type { Driver, DriverLink, Trip } from '@prisma/client';
import { HttpError, notFound } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { newSessionToken } from '../../lib/password';
import { prisma } from '../../lib/prisma';
import type { Actor } from '../../types/auth.types';

/**
 * Driver links: a carrier sends one driver a link for one trip. The driver opens it on a phone with no login.
 * Only the SHA-256 hash of the random token is stored, and the token is never logged or audited.
 */

export const LINK_DAYS = 30;
/** The trip stages in which a link can be sent. */
const SENDABLE = ['READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD', 'DELIVERED'];

const wrongState = (m: string) => new HttpError(409, 'WRONG_STATE', m);
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

async function tripOf(tripId: string, carrierId: string) {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, carrierId },
    include: { documents: { where: { kind: 'POD', isVoid: false }, select: { id: true } } },
  });
  if (!trip) throw notFound('That shipment no longer exists, or it was not sent to you.');
  return trip;
}

const canSendFor = (t: { status: string; driverId: string | null; documents: unknown[] }) =>
  SENDABLE.includes(t.status) && !!t.driverId && t.documents.length === 0;

/** Makes a new link for the trip's driver and ends the earlier ones. The path is shown once. */
export async function createDriverLink(tripId: string, carrierId: string, by: Actor) {
  const trip = await tripOf(tripId, carrierId);
  if (!canSendFor(trip)) {
    throw wrongState('A driver link can be sent once the LR is issued, until the POD is uploaded.');
  }
  const token = newSessionToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LINK_DAYS * 86400_000);
  const driver = await prisma.driver.findUnique({ where: { id: trip.driverId! }, select: { name: true } });
  await prisma.$transaction(async (tx) => {
    await tx.driverLink.updateMany({ where: { tripId, revokedAt: null }, data: { revokedAt: now } });
    await tx.driverLink.create({
      data: { tripId, driverId: trip.driverId!, tokenHash: hashToken(token), createdById: by.id, expiresAt },
    });
    await audit(by.id, 'DRIVER_LINK_SENT', { driver: driver?.name ?? null, by: by.name }, { tripId }, tx);
  });
  return { path: `/d/${token}`, expiresAt };
}

/** Ends every live link of the trip. Quiet when there is none. */
export async function revokeDriverLink(tripId: string, carrierId: string, by: Actor): Promise<void> {
  await tripOf(tripId, carrierId);
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.driverLink.updateMany({
      where: { tripId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count > 0) await audit(by.id, 'DRIVER_LINK_CANCELLED', { by: by.name }, { tripId }, tx);
  });
}

/** Whether a link can be sent, and the state of the live one (no token: it is not kept). */
export async function driverLinkStatus(tripId: string, carrierId: string) {
  const trip = await tripOf(tripId, carrierId);
  const now = new Date();
  const link = await prisma.driverLink.findFirst({
    where: { tripId, driverId: trip.driverId ?? '', revokedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: 'desc' },
  });
  return {
    canSend: canSendFor(trip),
    active: !!link,
    createdAt: link?.createdAt ?? null,
    expiresAt: link?.expiresAt ?? null,
    lastOpenedAt: link?.lastOpenedAt ?? null,
  };
}

const ended = () => new HttpError(410, 'LINK_ENDED', 'This link has ended. Call your transporter for a new one.');

/** The link, trip and driver behind a token. One refusal for every kind of dead link, so nothing is revealed. */
export async function resolveDriverLink(token: string): Promise<{ link: DriverLink; trip: Trip; driver: Driver }> {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw ended();
  const link = await prisma.driverLink.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { trip: true, driver: true },
  });
  if (!link || link.revokedAt || link.expiresAt <= new Date()) throw ended();
  const { trip, driver, ...row } = link;
  if (trip.status === 'CANCELLED' || !driver.isActive || trip.driverId !== row.driverId) throw ended();
  return { link: row, trip, driver };
}
