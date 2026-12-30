import { prisma } from '../../lib/prisma';
import { notifyDriver, shortTitle, whenText } from './notification.service';
import { MSG } from '../whatsapp/messages';
import { inBackground, sendText } from '../whatsapp/outbound.service';
import { NOTICE } from './notification.kinds';

/** What a driver's notice needs of a trip (a loaded TripFull fits). */
interface TripFacts {
  id: string;
  number: string;
  pickupDate: Date | null;
  reportingAt?: Date | null;
  pickupEta?: Date | null;
  pickupAddress?: { city: string } | null;
  dropAddress?: { city: string } | null;
  carrierId?: string | null;
}

/** The time the driver is expected: the reporting time or pickup ETA when set, else the pickup date. */
const startText = (t: TripFacts) => {
  const at = t.reportingAt ?? t.pickupEta;
  return at ? whenText(at) : whenText(t.pickupDate, false);
};

/**
 * Whether the trip is still this driver's (and the same carrier's). Notices go out after commit, so the trip may have
 * moved on since the change that caused them was read.
 */
async function stillOn(driverId: string, t: { id: string; carrierId?: string | null }) {
  const where = { id: t.id, driverId, ...(t.carrierId ? { carrierId: t.carrierId } : {}) };
  return !!(await prisma.trip.findFirst({ where, select: { id: true } }).catch(() => null));
}

/**
 * "SH-24190 assigned: Chennai → Bengaluru, Sat 19 Dec 9:00, TN 09 AB 1234". Only reaches a driver who has a login.
 * The one create-if-missing step for the current assignment, shared by assigning and by the trip-list backfill: the
 * login is locked while it looks and writes. The current assignment is told when the driver's latest on/off notice for
 * the trip is "assigned" (with the same words, unless `anyWording`, the backfill). So being taken off and put back, or
 * a changed truck or time, tells the driver again. Never throws.
 */
export async function tellDriverAssigned(
  driverId: string | null | undefined,
  t: TripFacts,
  truckNumber: string,
  anyWording = false,
) {
  if (!driverId) return;
  const route = `${t.pickupAddress?.city ?? '?'} → ${t.dropAddress?.city ?? '?'}`;
  const title = shortTitle(`${t.number} assigned: ${route}, ${[startText(t), truckNumber].filter(Boolean).join(', ')}`);
  try {
    const u = await prisma.user.findFirst({ where: { driverId, isActive: true }, select: { id: true } });
    if (!u || !(await stillOn(driverId, t))) return;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${u.id} FOR UPDATE`;
      const last = await tx.notification.findFirst({
        where: { userId: u.id, tripId: t.id, kind: { in: [NOTICE.DRIVER_ASSIGNED, NOTICE.DRIVER_UNASSIGNED] } },
        orderBy: { createdAt: 'desc' },
      });
      if (last?.kind === NOTICE.DRIVER_ASSIGNED && (anyWording || last.title === title)) return;
      await notifyDriver(driverId, { kind: NOTICE.DRIVER_ASSIGNED, tripId: t.id, title }, tx);
    });
  } catch (e) {
    console.error('Could not tell the driver about an assignment', e);
  }
}

/**
 * Something the carrier (or the shipper's decision) changed on the driver's trip. Never for the driver's own updates,
 * and never with money: no freight, extra cost, who pays, invoice or claim.
 */
export async function tellDriverTrip(
  driverId: string | null | undefined,
  t: { id: string; number: string; carrierId: string | null },
  kind: string,
  what: string,
  body?: string,
) {
  if (driverId && (await stillOn(driverId, t)))
    await notifyDriver(driverId, { kind, tripId: t.id, title: shortTitle(`${t.number} ${what}`), body });
}

/** "new ETA Sat 19 Dec 9:00". */
export const etaNotice = (eta: Date | string) => `new ETA ${whenText(new Date(eta))}`;

/** After a carrier user resets the driver's app password (the driver is signed out everywhere). */
export const tellDriverPasswordReset = (driverId: string, by: string) =>
  notifyDriver(driverId, { kind: NOTICE.DRIVER_PASSWORD_RESET, title: shortTitle(`Your password was reset by ${by}`) });

/** WhatsApp texts go whether or not the driver has an app login (fire and forget; the app notice needs a login). */
export const tellDriverOff = async (driverId: string | null | undefined, t: TripFacts) => {
  if (driverId) inBackground(sendText(driverId, t.id, MSG.off(t.number), 'TRIP_UPDATE'));
  await notifyDriver(driverId, { kind: NOTICE.DRIVER_UNASSIGNED, tripId: t.id, title: `You're off ${t.number}` });
};

export async function tellDriverRescheduled(driverId: string | null | undefined, t: TripFacts) {
  if (driverId && (await stillOn(driverId, t))) {
    inBackground(sendText(driverId, t.id, MSG.rescheduled(t.number, startText(t)), 'TRIP_UPDATE'));
    await notifyDriver(driverId, {
      kind: NOTICE.TRIP_RESCHEDULED,
      tripId: t.id,
      title: shortTitle(`${t.number} rescheduled: ${startText(t)}`),
    });
  }
}

export const tellDriverCancelled = async (driverId: string | null | undefined, t: { id: string; number: string }) => {
  if (driverId) inBackground(sendText(driverId, t.id, MSG.cancelled(t.number), 'TRIP_UPDATE'));
  await notifyDriver(driverId, { kind: 'TRIP_CANCELLED', tripId: t.id, title: `${t.number} was cancelled` });
};

export const tellDriverLr = (driverId: string | null | undefined, t: { id: string; number: string }, lr: string) =>
  notifyDriver(driverId, { kind: NOTICE.LR_ISSUED, tripId: t.id, title: shortTitle(`${t.number} LR issued: ${lr}`) });
