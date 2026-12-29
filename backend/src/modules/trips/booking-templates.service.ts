import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { IST_OFFSET_MS } from '../../constants/time.constants';
import { toNumber } from '../../utils/number.utils';
import { toMaterialDtos } from './material.mapper';

/**
 * Past shipments as templates for a new booking ("Repeat a previous shipment"), and the user's usual goods, routes and
 * time ("Create a new shipment"). Read only: a template only fills a new draft; the booking itself goes through
 * readBooking / preview / create as any other, so every rule (addresses, contracts, rates, dates) is checked again.
 */

/** How many past shipments are read to find templates and habits. */
const HISTORY = 300;
export const DEFAULT_TEMPLATES = 3;
export const MAX_TEMPLATES = 30;
const MAX_SUGGESTIONS = 6;

const tripInclude = {
  pickupAddress: true,
  dropAddress: true,
  materials: { orderBy: { position: 'asc' } },
  carrier: { select: { id: true, name: true } },
} satisfies Prisma.TripInclude;
type HistoryTrip = Prisma.TripGetPayload<{ include: typeof tripInclude }>;

/** Only the shipments between these two saved places. */
export interface TemplateRoute {
  pickupAddressId: string;
  dropAddressId: string;
}

/** Shipments that may serve as a template: never cancelled, never with a rejected approval, both places still saved. */
async function history(companyId: string, route?: TemplateRoute): Promise<HistoryTrip[]> {
  return prisma.trip.findMany({
    where: {
      shipperId: companyId,
      ...route,
      status: { not: 'CANCELLED' },
      approvals: { none: { status: 'REJECTED' } },
      truckType: { not: null },
      pickupAddress: { isActive: true },
      dropAddress: { isActive: true },
    },
    include: tripInclude,
    orderBy: { createdAt: 'desc' },
    take: HISTORY,
  });
}

/** "09:00" of a reporting time, in India time. */
export const istTime = (d: Date | null | undefined) =>
  d ? new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(11, 16) : null;

/** The most frequent value (the newest wins a tie: lists are newest first). */
function usual<T>(values: (T | null | undefined)[]): T | null {
  const count = new Map<T, number>();
  for (const v of values) if (v !== null && v !== undefined) count.set(v, (count.get(v) ?? 0) + 1);
  let best: T | null = null;
  let most = 0;
  for (const [v, n] of count) if (n > most) [best, most] = [v, n];
  return best;
}

const weightTonnes = (t: HistoryTrip) => (t.weightKg != null ? Math.round(toNumber(t.weightKg)!) / 1000 : null);
const goodsName = (t: HistoryTrip) => t.materials[0]?.name ?? (t.material ?? '').split(',')[0]!.trim();
const signature = (t: HistoryTrip) =>
  [t.pickupAddressId, t.dropAddressId, t.truckType, (t.material ?? '').toLowerCase(), t.oversized].join('|');

/** One template card: the newest shipment of its kind, how often it was booked and its usual reporting time. */
function toTemplate(t: HistoryTrip, group: HistoryTrip[]) {
  return {
    id: t.id,
    number: t.number,
    pickupAddressId: t.pickupAddressId!,
    dropAddressId: t.dropAddressId!,
    lane: `${t.pickupAddress!.city} → ${t.dropAddress!.city}`,
    pickupName: t.pickupAddress!.name,
    dropName: t.dropAddress!.name,
    pickupCity: t.pickupAddress!.city,
    dropCity: t.dropAddress!.city,
    truckType: t.truckType!,
    bodyType: t.bodyType,
    material: t.material ?? '',
    // A repeat is a new consignment: the invoice and line weights are not carried over.
    materials: toMaterialDtos(t.materials).map((m) => ({ ...m, weightKg: null, invoice: null })),
    oversized: t.oversized,
    weightTonnes: weightTonnes(t),
    sourcingMode: t.sourcingMode,
    carrierId: t.carrier?.id ?? null,
    carrierName: t.carrier?.name ?? null,
    receiverContact: t.receiverContact,
    lastBooked: t.createdAt,
    pickupDate: t.pickupDate,
    usualTime: usual(group.map((g) => istTime(g.reportingAt))),
    times: group.length,
  };
}
export type BookingTemplate = ReturnType<typeof toTemplate>;

/** The template's kind, as signature() says it for a trip. */
const templateSignature = (t: BookingTemplate) => [t.pickupAddressId, t.dropAddressId, t.truckType, t.material.toLowerCase(), t.oversized].join('|');

const matches = (t: BookingTemplate, q: string) =>
  [t.number, t.lane, t.pickupName, t.dropName, t.truckType, t.bodyType, t.material, t.carrierName, t.sourcingMode]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(q);

/**
 * The user's recent shipments, one per kind (same places, truck and goods), newest first. `q` searches the reference,
 * places, truck, goods and carrier; `route` keeps one pickup and drop. Cancelled and rejected shipments are never offered.
 */
export async function bookingTemplates(companyId: string, opts: { q?: string; limit?: number; route?: TemplateRoute } = {}) {
  const trips = await history(companyId, opts.route);
  const groups = new Map<string, HistoryTrip[]>();
  for (const t of trips) {
    const key = signature(t);
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const q = (opts.q ?? '').trim().toLowerCase();
  const limit = Math.min(Math.max(opts.limit ?? DEFAULT_TEMPLATES, 1), MAX_TEMPLATES);
  // A search also finds an older shipment by its own reference, not only the newest of its kind.
  const all = [...groups.values()].map((g) => toTemplate(g[0]!, g));
  const byRef = q ? trips.filter((t) => t.number.toLowerCase() === q).map((t) => toTemplate(t, groups.get(signature(t))!)) : [];
  const found = q ? [...byRef, ...all.filter((t) => matches(t, q) && !byRef.some((r) => templateSignature(r) === templateSignature(t)))] : all;
  return { recent: found.slice(0, limit), total: found.length };
}

/** What the user usually ships, where and when: the suggestions of "Create a new shipment". Empty lists without history. */
export async function bookingSuggestions(companyId: string) {
  const trips = await history(companyId);
  const goods = new Map<string, HistoryTrip[]>();
  const routes = new Map<string, HistoryTrip[]>();
  for (const t of trips) {
    const name = goodsName(t);
    const unit = t.materials[0]?.packageUnit ?? '';
    if (name) {
      const gk = `${name.toLowerCase()}|${unit.toLowerCase()}`;
      goods.set(gk, [...(goods.get(gk) ?? []), t]);
    }
    const rk = `${t.pickupAddressId}|${t.dropAddressId}`;
    routes.set(rk, [...(routes.get(rk) ?? []), t]);
  }
  const top = (m: Map<string, HistoryTrip[]>) =>
    [...m.values()].sort((a, b) => b.length - a.length || b[0]!.createdAt.getTime() - a[0]!.createdAt.getTime()).slice(0, MAX_SUGGESTIONS);
  return {
    goods: top(goods).map((g) => ({
      material: goodsName(g[0]!),
      packageUnit: g[0]!.materials[0]?.packageUnit ?? null,
      packageQty: g[0]!.materials[0]?.packageQty ?? null,
      weightTonnes: weightTonnes(g[0]!),
      times: g.length,
    })),
    routes: top(routes).map((g) => ({
      pickupAddressId: g[0]!.pickupAddressId!,
      dropAddressId: g[0]!.dropAddressId!,
      pickupName: g[0]!.pickupAddress!.name,
      dropName: g[0]!.dropAddress!.name,
      pickupCity: g[0]!.pickupAddress!.city,
      dropCity: g[0]!.dropAddress!.city,
      lane: `${g[0]!.pickupAddress!.city} → ${g[0]!.dropAddress!.city}`,
      truckType: usual(g.map((t) => t.truckType)),
      // The reporting time (India time, "HH:mm") of the newest shipment on this route that had one.
      lastTime: g.map((t) => istTime(t.reportingAt)).find(Boolean) ?? null,
      carrierId: usual(g.filter((t) => t.sourcingMode === 'CONTRACT').map((t) => t.carrierId)),
      times: g.length,
    })),
    usualTime: usual(trips.map((t) => istTime(t.reportingAt))),
  };
}
export type BookingSuggestions = Awaited<ReturnType<typeof bookingSuggestions>>;
