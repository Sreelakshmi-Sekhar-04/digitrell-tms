import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { IST_TIME_ZONE } from '../../constants/time.constants';
import { inr } from '../../utils/format.utils';
import { toNumber } from '../../utils/number.utils';

type Tx = Prisma.TransactionClient;

/** One bell notification. */
export interface NotificationInput {
  kind: string;
  tripId?: string | null;
  title: string;
  body?: string;
}

/** Tells every active user of the shipper company (in-app bell). */
export async function notifyShipper(companyId: string, n: NotificationInput, tx: Tx | typeof prisma = prisma) {
  // A driver login gets only its own trips' notices (notifyDriver), never the company's.
  const users = await tx.user.findMany({
    where: { companyId, isActive: true, role: { not: 'DRIVER' } },
    select: { id: true },
  });
  if (!users.length) return;
  await tx.notification.createMany({
    data: users.map((u) => ({
      companyId,
      userId: u.id,
      kind: n.kind,
      tripId: n.tripId ?? null,
      title: n.title,
      body: n.body ? n.body.slice(0, 300) : null,
    })),
  });
}

/** Same for the carrier company's active users (carrier bell). Never throws: a bell must not fail a business action. */
export async function notifyCarrier(
  carrierCompanyId: string | null | undefined,
  n: NotificationInput,
  tx: Tx | typeof prisma = prisma,
) {
  if (!carrierCompanyId) return;
  try {
    await notifyShipper(carrierCompanyId, n, tx);
  } catch {
    /* ignore */
  }
}

/** "New quote request SH-x: Kochi → Bengaluru, 19ft, ₹50,000 — reply by 12:32" for the carrier whose offer is open on this trip. */
export async function notifyOfferToCarrier(
  tripId: string,
  carrierId: string,
  kind: 'LOAD_OFFER' | 'OFFER_EXTENDED' = 'LOAD_OFFER',
) {
  try {
    const q = await prisma.quote.findFirst({
      where: { tripId, carrierId, status: 'REQUESTED' },
      include: { trip: { include: { pickupAddress: true, dropAddress: true, lane: true } } },
    });
    if (!q) return;
    const t = q.trip;
    const lane = `${t.pickupAddress?.city ?? t.lane?.origin ?? ''} → ${t.dropAddress?.city ?? t.lane?.destination ?? ''}`;
    const by = q.respondBy
      ? q.respondBy.toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: IST_TIME_ZONE,
        })
      : null;
    const tail = `${t.truckType ?? ''}${q.amount != null ? `, ${inr(toNumber(q.amount)!)}` : ''}${by ? ` — reply by ${by}` : ''}`;
    await notifyCarrier(
      carrierId,
      kind === 'LOAD_OFFER'
        ? { kind, tripId, title: `New quote request ${t.number}: ${lane}, ${tail}` }
        : { kind, tripId, title: `More time to answer ${t.number}: ${lane}${by ? ` — reply by ${by}` : ''}` },
    );
  } catch {
    /* ignore */
  }
}

/** Trip number for a notification title. */
export async function tripNumber(tripId: string) {
  return (await prisma.trip.findUnique({ where: { id: tripId }, select: { number: true } }))?.number ?? 'the shipment';
}

/** The bell: the user's 30 latest notifications and how many are unread. */
export async function listNotifications(userId: string, companyId: string) {
  const where = { userId, companyId };
  const [rows, unreadCount] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: 30 }),
    prisma.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return {
    unreadCount,
    notifications: rows.map((n) => ({
      id: n.id,
      kind: n.kind,
      tripId: n.tripId,
      title: n.title,
      body: n.body,
      read: n.readAt != null,
      createdAt: n.createdAt,
    })),
  };
}

export async function markAllRead(userId: string, companyId: string) {
  const r = await prisma.notification.updateMany({
    where: { userId, companyId, readAt: null },
    data: { readAt: new Date() },
  });
  return { ok: true, marked: r.count };
}

export async function markRead(userId: string, companyId: string, id: string) {
  const r = await prisma.notification.updateMany({
    where: { id, userId, companyId, readAt: null },
    data: { readAt: new Date() },
  });
  if (r.count === 0 && !(await prisma.notification.findFirst({ where: { id, userId } })))
    throw notFound('That notification no longer exists.');
  return { ok: true };
}

/** Same as notifyShipper but never throws: a bell must not fail a business action. */
export async function tellShipper(
  shipperCompanyId: string | null | undefined,
  n: NotificationInput,
  tx: Tx | typeof prisma = prisma,
) {
  if (!shipperCompanyId) return;
  try {
    await notifyShipper(shipperCompanyId, n, tx);
  } catch {
    /* ignore */
  }
}

/** Notice titles stay short: key fact first, at most 70 characters. */
export const shortTitle = (s: string) => (s.length <= 70 ? s : `${s.slice(0, 69)}…`);

/** Tells one driver (their app login), when they have one. Never throws. */
export async function notifyDriver(driverId: string | null | undefined, n: NotificationInput, tx: Tx | typeof prisma = prisma) {
  if (!driverId) return;
  try {
    const u = await tx.user.findFirst({ where: { driverId, isActive: true }, select: { id: true, companyId: true } });
    if (!u) return;
    await tx.notification.create({
      data: { companyId: u.companyId, userId: u.id, kind: n.kind, tripId: n.tripId, title: n.title, body: n.body ? n.body.slice(0, 300) : null },
    });
  } catch {
    /* ignore */
  }
}

/** "Sat 19 Dec 9:00" in India time; the time is left out for a bare date. */
export function whenText(d: Date | null | undefined, withTime = true) {
  if (!d) return '';
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: IST_TIME_ZONE }).replace(',', '');
  if (!withTime) return day;
  const time = d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: false, timeZone: IST_TIME_ZONE });
  return `${day} ${time}`;
}
