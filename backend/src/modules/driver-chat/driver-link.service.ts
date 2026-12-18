import { createHash } from 'crypto';
import type { Driver, DriverLink, Prisma, Trip } from '@prisma/client';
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

async function tripOf(tripId: string, carrierId: string, db: Prisma.TransactionClient = prisma) {
  const trip = await db.trip.findFirst({
    where: { id: tripId, carrierId },
    include: { documents: { where: { kind: 'POD', isVoid: false }, select: { id: true } } },
  });
  if (!trip) throw notFound('That shipment no longer exists, or it was not sent to you.');
  const driver = trip.driverId ? await db.driver.findUnique({ where: { id: trip.driverId } }) : null;
  return { trip, driver };
}

const canSendFor = ({ trip, driver }: Awaited<ReturnType<typeof tripOf>>) =>
  SENDABLE.includes(trip.status) && !!driver?.isActive && trip.documents.length === 0;

/** Whether a link still opens: not cancelled or expired, the trip not cancelled, and its driver still the active one. */
const isLive = (
  link: Pick<DriverLink, 'driverId' | 'revokedAt' | 'expiresAt'>,
  trip: Pick<Trip, 'status' | 'driverId'>,
  driver: Pick<Driver, 'id' | 'isActive'> | null,
) =>
  !link.revokedAt &&
  link.expiresAt > new Date() &&
  trip.status !== 'CANCELLED' &&
  trip.driverId === link.driverId &&
  driver?.id === link.driverId &&
  driver.isActive;

/** Makes a new link for the trip's driver and ends the earlier ones. The path is shown once. */
export async function createDriverLink(tripId: string, carrierId: string, by: Actor) {
  const token = newSessionToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LINK_DAYS * 86400_000);
  await prisma.$transaction(async (tx) => {
    // Two requests at once take turns here, so the later one ends the link the earlier one made.
    await tx.$queryRaw`SELECT id FROM "Trip" WHERE id = ${tripId} FOR UPDATE`;
    const current = await tripOf(tripId, carrierId, tx);
    const { driver } = current;
    if (driver && !driver.isActive) throw wrongState('That driver is deactivated. Change the driver first.');
    if (!driver || !canSendFor(current))
      throw wrongState('A driver link can be sent once the LR is issued, until the POD is uploaded.');
    await tx.driverLink.updateMany({ where: { tripId, revokedAt: null }, data: { revokedAt: now } });
    await tx.driverLink.create({
      data: { tripId, driverId: driver.id, tokenHash: hashToken(token), createdById: by.id, expiresAt },
    });
    await audit(by.id, 'DRIVER_LINK_SENT', { driver: driver.name, by: by.name }, { tripId }, tx);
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
  const current = await tripOf(tripId, carrierId);
  const latest = await prisma.driverLink.findFirst({
    where: { tripId, revokedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  const link = latest && isLive(latest, current.trip, current.driver) ? latest : null;
  return {
    canSend: canSendFor(current),
    active: !!link,
    createdAt: link?.createdAt ?? null,
    expiresAt: link?.expiresAt ?? null,
    lastOpenedAt: link?.lastOpenedAt ?? null,
  };
}

export const linkEnded = () =>
  new HttpError(410, 'LINK_ENDED', 'This link has ended. Call your transporter for a new one.');

/** The link, trip and driver behind a token. One refusal for every kind of dead link, so nothing is revealed. */
export async function resolveDriverLink(token: string): Promise<{ link: DriverLink; trip: Trip; driver: Driver }> {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw linkEnded();
  const link = await prisma.driverLink.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { trip: true, driver: true },
  });
  if (!link || !isLive(link, link.trip, link.driver)) throw linkEnded();
  const { trip, driver, ...row } = link;
  return { link: row, trip, driver };
}
