import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { DAY_MS, IST_OFFSET_MS } from '../../constants/time.constants';
import { istDateTime } from '../../utils/date.utils';
import { isoDate } from '../../utils/format.utils';
import { toNumber } from '../../utils/number.utils';
import { listApprovals } from '../approvals/approval.service';
import { getPolicy } from '../policies/policy.service';
import { tripInclude } from '../tender/tender.service';
import { tripSummary } from '../trips/trip.mapper';
import { daysToExpiry, expiringSoon } from '../masters/rate-card.service';
import { avg, pct, roundHalfAway } from './insight.utils';
import { HOUR_MS, tripHealth } from './trip-health';

/** Start of the current/previous calendar month in India, as UTC instants. */
function monthStart(offset: number) {
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  const d = new Date(Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth() + offset, 1));
  return new Date(d.getTime() - IST_OFFSET_MS);
}

const monthLabel = (from: Date) =>
  new Date(from.getTime() + IST_OFFSET_MS).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

export function periodOf(key: string) {
  if (key === 'last-month') {
    const from = monthStart(-1);
    const to = monthStart(0);
    return { key, from, to, label: monthLabel(from) };
  }
  if (key === '90d')
    return { key, from: new Date(Date.now() - 90 * DAY_MS), to: new Date(Date.now() + DAY_MS), label: 'Last 90 days' };
  const from = monthStart(0);
  return { key: 'month', from, to: new Date(Date.now() + DAY_MS), label: monthLabel(from) };
}

type T = Prisma.TripGetPayload<{
  include: { lane: true; carrier: { select: { id: true; name: true } }; pickupAddress: true; dropAddress: true };
}>;
const onTime = (t: T) => !!(t.deliveredAt && t.promisedEta && t.deliveredAt <= t.promisedEta);
const podDays = (t: T) =>
  t.deliveredAt && t.podAcceptedAt ? (t.podAcceptedAt.getTime() - t.deliveredAt.getTime()) / DAY_MS : null;

/** All figures for one period, computed by fixed rules from the trip records. */
export async function metrics(shipperId: string, from: Date, to: Date) {
  const include = {
    lane: true,
    carrier: { select: { id: true, name: true } },
    pickupAddress: true,
    dropAddress: true,
  } as const;
  const [awarded, delivered, booked, claims] = await Promise.all([
    prisma.trip.findMany({
      where: { shipperId, awardedAt: { gte: from, lt: to }, status: { not: 'CANCELLED' } },
      include,
    }),
    prisma.trip.findMany({ where: { shipperId, deliveredAt: { gte: from, lt: to } }, include }),
    prisma.trip.count({ where: { shipperId, createdAt: { gte: from, lt: to } } }),
    prisma.claim.findMany({
      where: { trip: { shipperId }, createdAt: { gte: from, lt: to }, status: { not: 'WITHDRAWN' } },
    }),
  ]);
  const spend = awarded.reduce((s, t) => s + (toNumber(t.awardedAmount) ?? 0), 0);
  const withBudget = awarded.filter((t) => t.budget != null);
  const budget = withBudget.reduce((s, t) => s + toNumber(t.budget)!, 0);
  const measured = delivered.filter((t) => t.promisedEta);

  const lanes = new Map<string, { lane: string; trips: number; spend: number; budget: number }>();
  for (const t of awarded) {
    const key = `${t.pickupAddress?.city ?? t.lane?.origin} → ${t.dropAddress?.city ?? t.lane?.destination}`;
    const row = lanes.get(key) ?? { lane: key, trips: 0, spend: 0, budget: 0 };
    row.trips += 1;
    row.spend += toNumber(t.awardedAmount) ?? 0;
    row.budget += toNumber(t.budget) ?? 0;
    lanes.set(key, row);
  }

  const carriers = new Map<string, { carrier: string; trips: number; delivered: T[]; vsBudget: number[] }>();
  for (const t of awarded) {
    if (!t.carrier) continue;
    const row = carriers.get(t.carrier.id) ?? { carrier: t.carrier.name, trips: 0, delivered: [], vsBudget: [] };
    row.trips += 1;
    if (t.budget) row.vsBudget.push(((toNumber(t.awardedAmount)! - toNumber(t.budget)!) / toNumber(t.budget)!) * 100);
    carriers.set(t.carrier.id, row);
  }
  for (const t of delivered) {
    if (!t.carrier) continue;
    const row = carriers.get(t.carrier.id) ?? { carrier: t.carrier.name, trips: 0, delivered: [], vsBudget: [] };
    row.delivered.push(t);
    carriers.set(t.carrier.id, row);
  }

  return {
    kpis: {
      trips: booked,
      awarded: awarded.length,
      spend,
      budget: withBudget.length ? budget : null,
      delivered: delivered.length,
      onTimePct: pct(measured.filter(onTime).length, measured.length),
      avgPodDays: avg(delivered.map(podDays).filter((x): x is number => x != null)),
      claims: claims.length,
      claimValue: claims.reduce((s, c) => s + toNumber(c.amount)!, 0),
    },
    byLane: [...lanes.values()].sort((a, b) => b.spend - a.spend),
    scorecard: [...carriers.values()]
      .map((c) => {
        const m = c.delivered.filter((t) => t.promisedEta);
        return {
          carrier: c.carrier,
          trips: c.trips,
          delivered: c.delivered.length,
          onTimePct: pct(m.filter(onTime).length, m.length),
          avgPodDays: avg(c.delivered.map(podDays).filter((x): x is number => x != null)),
          vsBudgetPct: c.vsBudget.length ? roundHalfAway(avg(c.vsBudget)!) : null,
        };
      })
      .sort((a, b) => b.trips - a.trips),
  };
}

const HEALTH_RANK = { delayed: 0, 'at-risk': 1, 'on-track': 2 } as const;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Active trips for the Home table (most urgent first, max 50) plus counts by the fixed health rule. */
function activeBoard(
  active: Awaited<ReturnType<typeof prisma.trip.findMany<{ include: typeof tripInclude }>>>,
  podRule: string,
) {
  const now = Date.now();
  const all = active.map((t) => ({ t, h: tripHealth(t, now) }));
  const late = all.filter((x) => x.h.health === 'delayed');
  const stats = {
    active: all.length,
    onTrack: all.filter((x) => x.h.health === 'on-track').length,
    atRisk: all.filter((x) => x.h.health === 'at-risk').length,
    delayed: late.length,
    avgDelayHours: late.length ? Math.round((avg(late.map((x) => (now - x.h.due!) / HOUR_MS)) ?? 0) * 10) / 10 : null,
  };
  const rows = all
    .sort(
      (a, b) =>
        HEALTH_RANK[a.h.health] - HEALTH_RANK[b.h.health] ||
        (a.h.due ?? Infinity) - (b.h.due ?? Infinity) ||
        b.t.updatedAt.getTime() - a.t.updatedAt.getTime(),
    )
    .slice(0, 50)
    .map(({ t, h }) => ({
      ...tripSummary(t, podRule),
      health: h.health as 'on-track' | 'at-risk' | 'delayed' | null,
      eta: iso(t.eta ?? t.promisedEta),
      promisedEta: iso(t.promisedEta),
      lastLocation: t.lastLocation,
      lastUpdateAt: iso(t.lastUpdateAt),
      awardedAt: iso(t.awardedAt),
      deliveredAt: iso(t.deliveredAt),
      podAcceptedAt: iso(t.podAcceptedAt),
      documents: t.documents
        .filter((d) => !d.isVoid)
        .map((d) => ({ kind: d.kind, number: d.number, fileUrl: d.fileUrl })),
      invoice: t.invoices[0] ? { number: t.invoices[0].number } : null,
    }));
  return { rows, stats };
}

/** Rate cards ending within 30 days (info card on Home; expired cards keep their existing behaviour). */
export async function rateCardAlertsFor(shipperId: string) {
  const cards = await prisma.rateCard.findMany({
    where: { shipperId, validTo: { not: null } },
    include: { carrier: { select: { id: true, name: true } } },
  });
  return cards
    .filter(expiringSoon)
    .map((c) => ({
      carrierId: c.carrier.id,
      carrier: c.carrier.name,
      validTo: isoDate(c.validTo)!,
      daysToExpiry: daysToExpiry(c)!,
    }))
    .sort((a, b) => a.daysToExpiry - b.daysToExpiry);
}

/** First-time setup checklist (Home shows it until the first shipment is booked). */
export async function setupSteps(shipperId: string, updatedById: string | null, tripCount: number) {
  const [laneCount, lanesWithCarriers, addresses] = await Promise.all([
    prisma.lane.count({ where: { shipperId, isActive: true } }),
    prisma.lane.count({ where: { shipperId, isActive: true, carriers: { some: {} } } }),
    prisma.address.count({ where: { companyId: shipperId, isActive: true } }),
  ]);
  return [
    { id: 'addresses', title: 'Save your addresses', done: addresses > 0 },
    { id: 'lanes', title: 'Add your lanes', done: laneCount > 0 },
    { id: 'carriers', title: 'Approve carriers', done: lanesWithCarriers > 0 },
    { id: 'limits', title: 'Check approval limits', done: !!updatedById },
    { id: 'booking', title: 'Book a shipment', done: tripCount > 0 },
  ];
}

/** The Home dashboard: setup checklist, approvals, rate-card alerts, active trips and this month's figures. */
/** Months the Home tiles can show: this month and the 5 before it (offset 0 to -5). */
export const DASHBOARD_MONTHS = 6;
export function monthOffsetOf(key: unknown) {
  const m = /^(d{4})-(d{2})$/.exec(String(key ?? ''));
  if (!m) return 0;
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  const diff = (Number(m[1]) - nowIst.getUTCFullYear()) * 12 + (Number(m[2]) - 1 - nowIst.getUTCMonth());
  return diff <= 0 && diff > -DASHBOARD_MONTHS ? diff : 0;
}

export async function dashboard(shipperId: string, offset = 0) {
  // This month so far is compared with the same days of last month; a past month with the whole month before.
  const from = monthStart(offset);
  const to = offset === 0 ? new Date(Date.now() + DAY_MS) : monthStart(offset + 1);
  const span = offset === 0 ? Date.now() - from.getTime() : to.getTime() - from.getTime();
  const [approvals, policy, laneCount, lanesWithCarriers, tripCount, active, m, podsPending] = await Promise.all([
    listApprovals(shipperId),
    getPolicy(shipperId),
    prisma.lane.count({ where: { shipperId, isActive: true } }),
    prisma.lane.count({ where: { shipperId, isActive: true, carriers: { some: {} } } }),
    prisma.trip.count({ where: { shipperId } }),
    prisma.trip.findMany({
      where: { shipperId, status: { notIn: ['CLOSED', 'CANCELLED'] } },
      include: tripInclude,
    }),
    metrics(shipperId, from, to),
    prisma.trip.count({ where: { shipperId, status: 'DELIVERED' } }),
  ]);
  const prevFrom = monthStart(offset - 1);
  const before = await metrics(shipperId, prevFrom, new Date(Math.min(prevFrom.getTime() + span, from.getTime())));
  const byKind: Record<string, number> = {};
  for (const a of approvals) byKind[a.kind] = (byKind[a.kind] ?? 0) + 1;
  const rateCardAlerts = await rateCardAlertsFor(shipperId);
  const board = activeBoard(active, policy.podRule);
  const addresses = await prisma.address.count({ where: { companyId: shipperId, isActive: true } });
  const setup = [
    { id: 'addresses', title: 'Save your addresses', done: addresses > 0 },
    { id: 'lanes', title: 'Add your lanes', done: laneCount > 0 },
    { id: 'carriers', title: 'Approve carriers', done: lanesWithCarriers > 0 },
    { id: 'limits', title: 'Check approval limits', done: !!policy.updatedById },
    { id: 'booking', title: 'Book a shipment', done: tripCount > 0 },
  ];
  return {
    firstTime: tripCount === 0,
    setup,
    approvals: approvals.slice(0, 6),
    approvalsCount: approvals.length,
    approvalsByKind: byKind,
    rateCardAlerts,
    activeTrips: board.rows,
    activeStats: board.stats,
    month: {
      label: monthLabel(from),
      key: new Date(from.getTime() + IST_OFFSET_MS).toISOString().slice(0, 7),
      current: offset === 0,
      ...m.kpis,
      podsPending,
      previous: { trips: before.kpis.trips, onTimePct: before.kpis.onTimePct, spend: before.kpis.spend },
    },
  };
}

/** Reports page: the period and every figure for it. */
export async function report(shipperId: string, periodKey: string) {
  const p = periodOf(periodKey);
  const m = await metrics(shipperId, p.from, p.to);
  return { period: { key: p.key, label: p.label, from: p.from, to: p.to }, ...m };
}

/** The trips of a period as CSV rows (header first), with the file name. */
export async function tripsCsv(shipperId: string, periodKey: string) {
  const p = periodOf(periodKey);
  const trips = await prisma.trip.findMany({
    where: { shipperId, createdAt: { gte: p.from, lt: p.to } },
    include: { lane: true, carrier: true, pickupAddress: true, dropAddress: true, invoices: true },
    orderBy: { createdAt: 'asc' },
  });
  const d = (x: Date | null) => (x ? istDateTime(x) : '');
  const rows: (string | number | null)[][] = [
    [
      'Shipment',
      'Booked (IST)',
      'From',
      'To',
      'Truck type',
      'Weight (t)',
      'Status',
      'Carrier',
      'Awarded (INR)',
      'Budget (INR)',
      'Delivered (IST)',
      'On time',
      'Invoice',
      'Invoice total (INR)',
      'Paid (IST)',
    ],
    ...trips.map((t) => {
      const inv = t.invoices.find((i) => i.status !== 'REPLACED');
      return [
        t.number,
        d(t.createdAt),
        t.pickupAddress?.city ?? '',
        t.dropAddress?.city ?? '',
        t.truckType,
        t.weightKg != null ? toNumber(t.weightKg)! / 1000 : null,
        t.status,
        t.carrier?.name ?? '',
        toNumber(t.awardedAmount),
        toNumber(t.budget),
        d(t.deliveredAt),
        t.deliveredAt && t.promisedEta ? (t.deliveredAt <= t.promisedEta ? 'Yes' : 'No') : '',
        inv?.number ?? '',
        inv ? toNumber(inv.total) : null,
        d(inv?.paidAt ?? null),
      ];
    }),
  ];
  return { filename: `shipments-${p.key}.csv`, rows };
}
