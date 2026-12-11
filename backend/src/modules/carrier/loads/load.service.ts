import type { Prisma, CarrierRate } from '@prisma/client';
import { podSummary } from '../../documents/pod-page.service';
import { lrStateOf } from '../../documents/lr-state.service';
import { driverHistory } from '../execution/driver-history.service';
import { receiptView } from '../../consignee-portal/receipt.mapper';
import type { Db } from '../../trips/trip.tx';
import { prisma } from '../../../lib/prisma';
import { HttpError, notFound } from '../../../errors/http-error';
import { formatTruckNumber } from '../../../utils/carrier.utils';
import { toNumber } from '../../../utils/number.utils';
import { tripInclude, expireOffers } from '../../tender/tender.service';
import { currentInvoice, podState } from '../../billing/billing.service';
import { getPolicy } from '../../policies/policy.service';
import { openException } from '../../trips/trip.mapper';
import { assignmentOptions } from '../execution/assignment.service';
import { draftFor } from '../execution/invoice.service';
import { eventTimeline, trackFlags } from '../execution/on-road.service';
import { BUSY } from '../fleet/fleet.constants';
import { LIST_LIMIT, RANK } from './load.constants';
import { toLoadDetail } from './load-detail.mapper';
import { myQuoteOf, summary, toActivity } from './load.mapper';
import type { ExtrasMap } from './load.types';

/**
 * The carrier's view of a trip. Built from the shared trip, but never exposes the shipper's budget,
 * other carriers' quotes or scores, or the shipper's internal notes (carrier spec §3.2).
 */

/**
 * Trips this carrier has been offered (offeredAt set; QUEUED offers are invisible) or won, most recent
 * first. Only this carrier's own offered quote is returned: other carriers' quotes never leave here.
 */
export async function myTrips(carrierId: string, where: Prisma.TripWhereInput = {}, take?: number, db: Db = prisma) {
  const trips = await db.trip.findMany({
    where: { AND: [where, { OR: [{ carrierId }, { quotes: { some: { carrierId, offeredAt: { not: null } } } }] }] },
    include: { ...tripInclude, shipper: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' },
    take,
  });
  return trips.map((t) => ({ ...t, quotes: t.quotes.filter((q) => q.carrierId === carrierId && q.offeredAt != null) }));
}
export type CarrierTrip = Awaited<ReturnType<typeof myTrips>>[number];

/** Moves offers whose response time passed on to the next carrier (the tender timer), before showing them. */
export async function syncOpen() {
  await expireOffers();
}

/** One of this carrier's loads, or a 404. */
export async function loadFor(id: string, carrierId: string) {
  const [t] = await myTrips(carrierId, { id });
  if (!t) throw notFound('That shipment no longer exists, or it was not sent to you.');
  return t;
}

/** One batched lookup for a list of trips (two queries, however many trips). */
export async function loadExtras(tripIds: string[], db: Db = prisma): Promise<ExtrasMap> {
  const flags = await trackFlags(tripIds, db);
  const approvals = tripIds.length
    ? await db.approval.findMany({
        where: { tripId: { in: tripIds }, kind: 'CARRIER_INVOICE' },
        orderBy: { createdAt: 'desc' },
        select: { tripId: true, status: true },
      })
    : [];
  const latest = new Map<string, string>();
  for (const a of approvals) if (!latest.has(a.tripId!)) latest.set(a.tripId!, a.status);
  const out: ExtrasMap = new Map();
  for (const id of tripIds) {
    const st = latest.get(id);
    out.set(id, {
      pickup: flags.get(id)?.pickup ?? false,
      drop: flags.get(id)?.drop ?? false,
      invoiceApproval: st === 'PENDING' || st === 'REJECTED' ? st : null,
    });
  }
  return out;
}

/** The carrier's own price list, used only as a trip cost reference for margins on Home; never prices offers. */
export const activeRateCards = (carrierId: string) =>
  prisma.carrierRate.findMany({ where: { carrierId, isActive: true } });

export function pickRate(
  cards: CarrierRate[],
  t: { shipperId: string; truckType: string | null; pickupDate: Date | null },
  origin: string | null,
  destination: string | null,
) {
  if (!origin || !destination || !t.truckType) return null;
  const on = (t.pickupDate ?? new Date()).getTime();
  const same = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;
  const rows = cards.filter(
    (r) =>
      r.truckType === t.truckType &&
      same(r.origin, origin) &&
      same(r.destination, destination) &&
      r.validFrom.getTime() <= on &&
      r.validTo.getTime() >= on &&
      (r.shipperId === t.shipperId || r.shipperId === null),
  );
  return rows.find((r) => r.shipperId === t.shipperId) ?? rows.find((r) => r.shipperId === null) ?? null;
}

/** Trucks of this type that can take a load that day: active, documents fine on the date, not busy. */
export async function freeTrucks(carrierId: string, truckType: string | null, on: Date | null) {
  if (!truckType) return [];
  const day = on ?? new Date();
  const trucks = await prisma.truck.findMany({
    where: { carrierId, truckType, isActive: true },
    orderBy: { number: 'asc' },
  });
  const busy = new Set(
    (
      await prisma.trip.findMany({
        where: { carrierId, truckId: { not: null }, status: { in: [...BUSY] } },
        select: { truckId: true },
      })
    ).map((t) => t.truckId),
  );
  const ok = (d: Date | null) => !!d && d >= day;
  return trucks.filter(
    (t) =>
      !busy.has(t.id) &&
      ok(t.rcExpiry) &&
      ok(t.insuranceExpiry) &&
      ok(t.permitExpiry) &&
      ok(t.fitnessExpiry) &&
      ok(t.pucExpiry),
  );
}

/** The load list with the group counts; `group` and `q` (search text) only narrow what is returned. */
export async function listLoads(carrierId: string, group: string, search: string) {
  await syncOpen();
  const trips = await myTrips(carrierId, {}, LIST_LIMIT);
  const extras = await loadExtras(trips.map((t) => t.id));
  let list = trips.map((t) => summary(t, carrierId, extras));
  const counts = {
    all: list.length,
    action: list.filter((l) => l.group === 'action').length,
    transit: list.filter((l) => l.group === 'transit').length,
    delivered: list.filter((l) => l.group === 'delivered').length,
    closed: list.filter((l) => l.group === 'closed').length,
  };
  if (group !== 'all') list = list.filter((l) => l.group === group);
  const q = search.trim().toLowerCase();
  if (q)
    list = list.filter((l) =>
      [l.number, l.shipper, l.origin, l.destination, l.material].some((x) => x?.toLowerCase().includes(q)),
    );
  // Needs action first, then the most recent.
  list.sort((a, b) => RANK[a.group] - RANK[b.group]);
  return { loads: list, counts };
}

/** One load page: the summary plus, for the carrier that won it, the whole execution block. */
export async function getLoadDetail(carrierId: string, id: string) {
  await syncOpen();
  const t = await loadFor(id, carrierId);
  const extras = await loadExtras([t.id]);
  const base = summary(t, carrierId, extras);
  const q = t.quotes.find((x) => x.carrierId === carrierId);
  const mine = t.carrierId === carrierId;

  let offer = null;
  if (base.panel === 'offer' && q) {
    const free = await freeTrucks(carrierId, t.truckType, t.pickupDate);
    const mode = t.sourcingMode;
    const contract = q.rateCardLineId != null;
    offer = {
      amount: toNumber(q.amount),
      respondBy: q.respondBy,
      freeTrucks: free.map((f) => formatTruckNumber(f.number)),
      mode: mode ?? 'WATERFALL',
      action: mode === 'BROADCAST' && !contract ? 'QUOTE' : 'ACCEPT_OR_PASS',
      contractRate: contract ? toNumber(q.amount) : null,
      myQuote: null,
    };
  } else if (base.panel === 'quoted' && q) {
    offer = {
      amount: toNumber(q.amount),
      respondBy: q.respondBy,
      freeTrucks: [],
      mode: 'BROADCAST',
      action: q.rateCardLineId ? 'ACCEPT_OR_PASS' : 'QUOTE',
      contractRate: q.rateCardLineId ? toNumber(q.amount) : null,
      myQuote: myQuoteOf(q),
    };
  }

  const inv = mine ? currentInvoice(t) : null;
  const ex = mine ? openException(t) : null;
  const assign =
    mine && (base.panel === 'won' || base.panel === 'assigned') ? await assignmentOptions(carrierId, t) : null;
  const swapOptions = mine && base.panel === 'hold' ? await assignmentOptions(carrierId, t) : null;
  const timeline = mine ? await eventTimeline(t.id) : [];
  const billing = mine ? await draftFor(t, carrierId) : null;
  const podRule = mine ? (await getPolicy(t.shipperId)).podRule : 'DIGITAL';
  const pod = mine ? podState(t, podRule) : null;
  const podDocs = mine ? await podSummary(t.id) : null;
  const lrState = mine ? await lrStateOf(t.id) : null;
  const lastReminder = inv
    ? await prisma.auditLog.findFirst({
        where: { tripId: t.id, action: 'PAYMENT_REMINDER' },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      })
    : null;
  const rows = await prisma.auditLog.findMany({ where: { tripId: t.id }, orderBy: { createdAt: 'desc' }, take: 100 });
  const activity = toActivity(t, carrierId, rows);
  // Own loads only: who drove it (history), who receives it, and the consignee's own receipt.
  const [history, consignee, receipt] = mine
    ? await Promise.all([
        driverHistory(t.id),
        t.consigneeId ? prisma.consignee.findUnique({ where: { id: t.consigneeId } }) : null,
        prisma.deliveryConfirmation.findUnique({ where: { tripId: t.id } }),
      ])
    : [[], null, null];
  return {
    load: {
      driverHistory: history,
      consignee: consignee
        ? {
            name: consignee.name,
            contactName: consignee.contactName,
            phone: consignee.phone,
            deliveryNotes: consignee.deliveryNotes,
          }
        : null,
      receipt: receiptView(receipt),
      ...toLoadDetail({
        t,
        mine,
        base,
        extras,
        offer,
        assign,
        swapOptions,
        timeline,
        billing,
        pod,
        podDocs,
        lrState,
        inv,
        ex,
        lastReminder,
        activity,
      }),
    },
  };
}

/** One of this carrier's own loads that has a live LR (for printing), or a 404. */
export async function loadWithLr(id: string, carrierId: string) {
  const t = await loadFor(id, carrierId);
  if (t.carrierId !== carrierId || !t.documents.some((d) => d.kind === 'LR' && !d.isVoid)) {
    throw new HttpError(404, 'NOT_FOUND', 'No LR has been issued for this shipment yet.');
  }
  return t;
}
