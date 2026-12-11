import type { Prisma } from '@prisma/client';
import { contactView, locationView, tripConsigneeView } from '../consignees/consignee.mapper';
import { consigneeHistory } from '../consignees/consignee.service';
import { shipperReceiptView } from '../consignee-portal/receipt.mapper';
import { expectedOf } from '../consignee-portal/receipt.service';
import { listTripFiles } from '../documents/trip-file.service';
import { driverHistory as driverAssignmentHistory } from '../carrier/execution/driver-history.service';
import { prisma } from '../../lib/prisma';
import { CARRIER_PRIVATE_ACTIONS } from '../../constants/carrier.constants';
import { DAY_MS } from '../../constants/time.constants';
import { notFound } from '../../errors/http-error';
import { expireOffers, loadTrip, tripInclude } from '../tender/tender.service';
import { getPolicy } from '../policies/policy.service';
import { cancelPreview, editRules } from './exception.service';
import { sourcingActions, toActivityRow, tripDetail, tripSummary } from './trip.mapper';
import { GROUPS, PAGE_SIZE } from './trip.constants';
import { isTripView, tripIdsForView } from './trip-attention';
import type { TripListQuery } from './trip.validation';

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
    case 'transit':
    case 'delivered':
    case 'closed':
      return { status: { in: [...GROUPS[tab]] } };
    default:
      return {};
  }
}

/** One page of the shipper's trips for a tab, search and filters, with the count behind each tab. */
export async function listTrips(shipperId: string, { tab, q, laneId, days, page, view }: TripListQuery) {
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
      orderBy: { createdAt: 'desc' },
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
  const logs = await prisma.auditLog.findMany({
    where: { tripId: trip.id, action: { notIn: CARRIER_PRIVATE_ACTIONS } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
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
  const extra = {
    cancel: cancelPreview(trip, role),
    edit: editRules(trip),
    canApprove: false,
    ...sourcingActions(trip),
  };
  const [consignee, receipt, driverHistory, consigneeChanges, company, contact, receiptFiles] = await Promise.all([
    trip.consigneeId ? prisma.consignee.findUnique({ where: { id: trip.consigneeId } }) : null,
    prisma.deliveryConfirmation.findUnique({ where: { tripId: trip.id } }),
    driverAssignmentHistory(trip.id),
    consigneeHistory(trip.id),
    prisma.company.findUnique({
      where: { id: shipperId },
      select: { name: true, gstin: true, pan: true, address: true },
    }),
    trip.consigneeContactId ? prisma.consigneeContact.findUnique({ where: { id: trip.consigneeContactId } }) : null,
    listTripFiles(trip.id, ['RECEIPT']),
  ]);
  const resolver = receipt?.resolvedById
    ? await prisma.user.findUnique({ where: { id: receipt.resolvedById }, select: { name: true } })
    : null;
  const consigneeView = tripConsigneeView(consignee);
  return {
    trip: {
      // Parties: who sends (consignor + pickup) and who receives (consignee + delivery location + contact).
      consignor: company && {
        name: company.name,
        gstin: company.gstin,
        pan: company.pan,
        address: company.address,
        pickup: trip.pickupAddress && locationView(trip.pickupAddress),
      },
      consignee: consigneeView && {
        ...consigneeView,
        deliveryLocation: trip.dropAddress && locationView(trip.dropAddress),
        contact: contact && contactView(contact),
      },
      receipt: shipperReceiptView(receipt, resolver?.name),
      receiptFiles: receiptFiles.map((f) => ({
        id: f.id,
        name: f.fileName,
        mimeType: f.mimeType,
        url: `/trips/${trip.id}/files/${f.id}`,
      })),
      // Shipment quantities as booked: what the receipt is compared with.
      expected: expectedOf(trip.materials),
      canRecordReceipt:
        !receipt &&
        !!trip.consigneeId &&
        ['IN_TRANSIT', 'DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'].includes(trip.status),
      driverHistory,
      consigneeHistory: consigneeChanges,
      ...tripDetail(trip, activity, {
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
