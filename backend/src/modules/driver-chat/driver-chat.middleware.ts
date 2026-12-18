import type { NextFunction, Request, Response } from 'express';
import type { Driver, Trip } from '@prisma/client';
import { HttpError } from '../../errors/http-error';
import { prisma } from '../../lib/prisma';
import { asyncHandler } from '../../utils/async-handler';
import { assertNotDone } from './driver-chat.service';
import { resolveDriverLink } from './driver-link.service';

const PER_MINUTE = 60;
const WINDOW_MS = 60_000;

/** Request times per link (in memory, so per API instance). */
const requests = new Map<string, number[]>();
setInterval(() => {
  const now = Date.now();
  for (const [id, times] of requests) if (now - times[times.length - 1] >= WINDOW_MS) requests.delete(id);
}, 10 * WINDOW_MS).unref();

function checkRate(linkId: string, now = Date.now()) {
  const recent = (requests.get(linkId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= PER_MINUTE)
    throw new HttpError(429, 'TOO_MANY_REQUESTS', 'Too many requests. Wait a minute and try again.');
  recent.push(now);
  requests.set(linkId, recent);
}

interface DriverSession {
  token: string;
  trip: Trip;
  driver: Driver;
}
/** The link's trip and driver, set by requireDriverLink. */
export const driverOf = (res: Response) => res.locals.driverChat as DriverSession;

/** Opens the link in the X-Driver-Link header, in place of a login. Runs before any upload is read. */
export const requireDriverLink = asyncHandler(async (req: Request, res: Response, next: NextFunction) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const token = req.get('X-Driver-Link') ?? '';
  const { link, trip, driver } = await resolveDriverLink(token);
  checkRate(link.id);
  await prisma.driverLink.update({ where: { id: link.id }, data: { lastOpenedAt: new Date() } });
  res.locals.driverChat = { token, trip, driver } satisfies DriverSession;
  next();
});

export const refuseWhenDone = asyncHandler(async (_req: Request, res: Response, next: NextFunction) => {
  await assertNotDone(driverOf(res).trip.id);
  next();
});
