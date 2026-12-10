import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { IST_TIME_ZONE } from '../../constants/time.constants';
import { inr } from '../../utils/format.utils';
import { toNumber } from '../../utils/number.utils';
import { INTERNAL_USER } from '../../constants/permission.constants';

type Tx = Prisma.TransactionClient;

/** One bell notification. */
export interface NotificationInput {
  kind: string;
  tripId: string;
  title: string;
  body?: string;
}

/**
 * Tells every active desk user of the shipper company (in-app bell). Driver and consignee logins are left out:
 * these titles can carry amounts and internal detail; they get their own notices through notifyUsers.
 */
export async function notifyShipper(companyId: string, n: NotificationInput, tx: Tx | typeof prisma = prisma) {
  const users = await tx.user.findMany({ where: { companyId, isActive: true, ...INTERNAL_USER }, select: { id: true } });
  if (!users.length) return;
  await tx.notification.createMany({
    data: users.map((u) => ({
      companyId,
      userId: u.id,
      kind: n.kind,
      tripId: n.tripId,
      title: n.title,
      body: n.body ?? null,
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

/** Notifies the given users (driver or consignee logins, or chosen desk users). Never throws. */
export async function notifyUsers(
  userIds: (string | null | undefined)[],
  n: NotificationInput,
  tx: Tx | typeof prisma = prisma,
) {
  const ids = Array.from(new Set(userIds.filter((x): x is string => !!x)));
  if (!ids.length) return;
  try {
    const users = await tx.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true, companyId: true } });
    if (!users.length) return;
    await tx.notification.createMany({
      data: users.map((u) => ({
        companyId: u.companyId,
        userId: u.id,
        kind: n.kind,
        tripId: n.tripId,
        title: n.title,
        body: n.body ?? null,
      })),
    });
  } catch {
    /* a notice must not fail a business action */
  }
}

/**
 * Tells the field apps about a trip: the assigned driver's login and/or the consignee's login (if it has one and
 * login access is on). Titles must carry no rates or internal detail. Never throws.
 */
export async function notifyTripField(
  tripId: string,
  who: { driver?: boolean; consignee?: boolean },
  n: Omit<NotificationInput, 'tripId'>,
) {
  try {
    const t = await prisma.trip.findUnique({
      where: { id: tripId },
      select: { driverId: true, consignee: { select: { userId: true, loginEnabled: true, isActive: true } } },
    });
    if (!t) return;
    const ids: (string | null)[] = [];
    if (who.driver && t.driverId)
      ids.push((await prisma.driver.findUnique({ where: { id: t.driverId }, select: { userId: true } }))?.userId ?? null);
    if (who.consignee && t.consignee?.loginEnabled && t.consignee.isActive) ids.push(t.consignee.userId);
    await notifyUsers(ids, { ...n, tripId });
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
