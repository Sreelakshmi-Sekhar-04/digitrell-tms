import type { Prisma } from '@prisma/client';
import { latestReasons } from './trip-reason.service';
import { prisma } from '../../lib/prisma';
import { CARRIER_PRIVATE_ACTIONS } from '../../constants/carrier.constants';
import { DAY_MS } from '../../constants/time.constants';
import { notFound } from '../../errors/http-error';
import { expireOffers, loadTrip, tripInclude } from '../tender/tender.service';
import { carrierHistory } from './carrier-history.service';
import { getPolicy } from '../policies/policy.service';
import { cancelPreview, editRules, liveEwbs } from './exception.service';
import { sourcingActions, toActivityRow, tripDetail, tripSummary } from './trip.mapper';
import { GROUPS, PAGE_SIZE } from './trip.constants';
import { isTripView, tripIdsForView } from './trip-attention';
import type { TripListQuery } from './trip.validation';
import { deliveryPhotos } from './delivery.service';

/** Moves on any offers whose response time has passed, so lists and inboxes are current. */
export async function syncDueTrips(_shipperId?: string) {
  await expireOffers();
}

function groupWhere(tab: string): Prisma.TripWhereInput {
  switch (tab) {
    case 'action':
      return {
        OR: [
          { status: { in: [...GROUPS.action] } },
          { status: 'QUOTES_REQUESTED', quotesClosedAt: { not: null } },
          { status: 'QUOTES_RECEIVED' },
        ],
      };
    // Booked and still finding a carrier (the "waiting" group of groupOf): used by the assistant's Manage bookings.
    case 'waiting':
      return {
        status: { in: ['REQUEST_RECEIVED', 'BOOKED', 'QUOTES_REQUESTED'] },
        NOT: { status: 'QUOTES_REQUESTED', quotesClosedAt: { not: null } },
      };
    case 'transit':
    case 'delivered':
    case 'closed':
      return { status: { in: [...GROUPS[tab]] } };
    default:
      return {};
  }
}

/** Whitelisted sort columns; ties (and no sort) fall back to newest booking first. */
function orderFor(sort: TripListQuery['sort'], dir: 'asc' | 'desc' = 'desc'): Prisma.TripOrderByWithRelationInput[] {
  const newest: Prisma.TripOrderByWithRelationInput = { createdAt: 'desc' };
  if (sort === 'booked') return [{ createdAt: dir }];
  if (sort === 'pickup') return [{ pickupDate: { sort: dir, nulls: 'last' } }, newest];
  if (sort === 'amount') return [{ awardedAmount: { sort: dir, nulls: 'last' } }, newest];
  if (sort === 'status') return [{ status: dir }, newest];
  return [newest];
}

/** One page of the shipper's trips for a tab, search and filters, with the count behind each tab. */
export async function listTrips(shipperId: string, { tab, q, laneId, days, page, view, sort, dir }: TripListQuery) {
  await syncDueTrips(shipperId);
  const policy = await getPolicy(shipperId);
  // A Home view (in transit, delayed, ...) is a list of ids from the same rules the Home counts use.
  const viewIds = isTripView(view) ? await tripIdsForView(shipperId, view) : null;

  const base: Prisma.TripWhereInput = {
    shipperId,
    ...(viewIds ? { id: { in: viewIds } } : {}),
    ...(laneId ? { laneId } : {}),
    ...(days > 0 ? { createdAt: { gte: new Date(Date.now() - days * DAY_MS) } } : {}),
    ...(q
      ? {
          OR: [
            { number: { contains: q, mode: 'insensitive' } },
            { reference: { contains: q, mode: 'insensitive' } },
            { material: { contains: q, mode: 'insensitive' } },
            { pickupAddress: { city: { contains: q, mode: 'insensitive' } } },
            { dropAddress: { city: { contains: q, mode: 'insensitive' } } },
            { carrier: { name: { contains: q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };
  const where = { AND: [base, groupWhere(tab)] };
  const [rows, total, ...counts] = await Promise.all([
    prisma.trip.findMany({
      where,
      include: tripInclude,
      orderBy: orderFor(sort, dir),
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.trip.count({ where }),
    ...['all', 'action', 'transit', 'delivered', 'closed'].map((t) =>
      prisma.trip.count({ where: { AND: [base, groupWhere(t)] } }),
    ),
  ]);
  return {
    trips: rows.map((t) => tripSummary(t, policy.podRule)),
    page,
    pageSize: PAGE_SIZE,
    total,
    counts: { all: counts[0], action: counts[1], transit: counts[2], delivered: counts[3], closed: counts[4] },
  };
}

/** The trip detail page: trip, activity feed and what the signed-in role may do (cancel, edit). */
export async function getTripDetail(shipperId: string, role: string, id: string) {
  await loadTrip(id, shipperId); // 404 for other companies
  await expireOffers();
  const trip = await loadTrip(id, shipperId);
  const logs = await prisma.auditLog.findMany({ where: { tripId: trip.id, action: { notIn: CARRIER_PRIVATE_ACTIONS } }, orderBy: { createdAt: 'desc' }, take: 50 });
  const userIds = [
    ...new Set(logs.map((l) => l.actor).filter((a) => !a.includes('-agent') && !a.startsWith('carrier:'))),
  ];
  const users = new Map(
    (await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } })).map((u) => [
      u.id,
      u.name,
    ]),
  );
  const activity = logs.map((l) => toActivityRow(l, users));
  const policy = await getPolicy(shipperId);
  // This shipper's own on-time record and warnings for each quoted carrier (never another shipper's data).
  const records = await carrierHistory(prisma, shipperId, [...new Set(trip.quotes.map((q) => q.carrierId))]);
  const extra = {
    cancel: cancelPreview(trip, role, await liveEwbs(prisma, trip.id)),
    edit: editRules(trip),
    canApprove: false,
    ...sourcingActions(trip),
    reasons: (await latestReasons([trip.id])).get(trip.id)!,
    deliveryPhotos: await deliveryPhotos(trip.id),
  };
  return {
    trip: {
      ...tripDetail(trip, activity, records, {
        podRule: policy.podRule,
        paymentApprovalAbove: Number(policy.paymentApprovalAbove),
        hardCopyPodForPayment: policy.hardCopyPodForPayment,
        paymentTermsDays: policy.paymentTermsDays,
        freeWaitingHours: policy.freeWaitingHours,
      }),
      ...extra,
    },
  };
}

/** The company's trip id for a number as users say it ("SH-1042", "sh-1042" or just "1042"); 404 otherwise. */
export async function findTripIdByNumber(shipperId: string, number: string) {
  const candidates = /^\d+$/.test(number) ? [`SH-${number}`, number] : [number];
  for (const n of candidates) {
    const trip = await prisma.trip.findFirst({
      where: { shipperId, number: { equals: n, mode: 'insensitive' } },
      select: { id: true },
    });
    if (trip) return trip.id;
  }
  throw notFound(`No trip ${number} in your company.`);
}
