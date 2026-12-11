import { prisma } from '../../lib/prisma';
import { DAY_MS } from '../../constants/time.constants';
import { listApprovals } from '../approvals/approval.service';
import { daysToExpiry, expiringSoon } from '../masters/rate-card.service';
import { metrics, periodOf } from './insight.service';
import { HOUR_MS, tripHealth } from './trip-health';

const rupees = (n: number | null) => (n == null ? null : Math.round(n));
const days1 = (n: number | null) => (n == null ? null : Math.round(n * 10) / 10);

type Metrics = Awaited<ReturnType<typeof metrics>>;

function kpis(m: Metrics) {
  const k = m.kpis;
  return {
    trips: k.trips,
    awarded: k.awarded,
    spend: rupees(k.spend),
    budget: rupees(k.budget),
    delivered: k.delivered,
    onTimePct: k.onTimePct,
    avgPodDays: days1(k.avgPodDays),
    claims: k.claims,
    claimValue: rupees(k.claimValue),
  };
}

const scorecard = (m: Metrics) =>
  m.scorecard.map((c) => ({
    carrier: c.carrier,
    trips: c.trips,
    onTimePct: c.onTimePct,
    avgPodDays: days1(c.avgPodDays),
    vsBudgetPct: c.vsBudgetPct,
  }));

const IST_MS = 5.5 * HOUR_MS;
const hours1 = (ms: number) => Math.round((ms / HOUR_MS) * 10) / 10;
const laneOf = (t: {
  pickupAddress: { city: string } | null;
  dropAddress: { city: string } | null;
  lane: { origin: string; destination: string } | null;
}) => `${t.pickupAddress?.city ?? t.lane?.origin} → ${t.dropAddress?.city ?? t.lane?.destination}`;

/** Active trips past or within 6 hours of the promised ETA, or with no location update for 12 hours or more. */
export async function buildAtRiskFacts(shipperId: string) {
  const now = Date.now();
  const trips = await prisma.trip.findMany({
    where: { shipperId, status: 'IN_TRANSIT' },
    include: { lane: true, carrier: { select: { name: true } }, pickupAddress: true, dropAddress: true },
  });
  const atRisk = trips.flatMap((t) => {
    const { due, last, reasons } = tripHealth(t, now);
    if (!reasons.length) return [];
    return [
      {
        shipment: t.number,
        lane: laneOf(t),
        carrier: t.carrier?.name ?? null,
        reasons,
        hoursLate: due != null && due < now ? hours1(now - due) : null,
        hoursLeft: due != null && due >= now ? hours1(due - now) : null,
        lastUpdateHoursAgo: last != null ? hours1(now - last) : null,
        lastLocation: t.lastLocation,
      },
    ];
  });
  return {
    rule: 'At risk = in transit and (past promised ETA, or within 6 hours of it, or no location update for 12 hours or more)',
    inTransit: trips.length,
    atRiskCount: atRisk.length,
    atRisk: atRisk.slice(0, 10),
  };
}

/** What needs attention today: approvals, shipments in transit, PODs to review, deliveries due today (IST day). */
export async function buildTodayFacts(shipperId: string) {
  const now = Date.now();
  const dayStart = Math.floor((now + IST_MS) / DAY_MS) * DAY_MS - IST_MS;
  const [approvals, inTransit, dueToday, podsToReview] = await Promise.all([
    listApprovals(shipperId),
    prisma.trip.count({ where: { shipperId, status: 'IN_TRANSIT' } }),
    prisma.trip.findMany({
      where: {
        shipperId,
        status: 'IN_TRANSIT',
        OR: [
          { promisedEta: { gte: new Date(dayStart), lt: new Date(dayStart + DAY_MS) } },
          { eta: { gte: new Date(dayStart), lt: new Date(dayStart + DAY_MS) } },
        ],
      },
      include: { lane: true, carrier: { select: { name: true } }, pickupAddress: true, dropAddress: true },
    }),
    prisma.trip.count({ where: { shipperId, status: 'DELIVERED' } }),
  ]);
  const kinds: Record<string, number> = {};
  for (const a of approvals) kinds[a.kind] = (kinds[a.kind] ?? 0) + 1;
  return {
    approvalsWaiting: { count: approvals.length, byKind: kinds },
    shipmentsInTransit: inTransit,
    podsToReview: podsToReview,
    deliveriesDueToday: {
      count: dueToday.length,
      shipments: dueToday
        .slice(0, 8)
        .map((t) => ({ shipment: t.number, lane: laneOf(t), carrier: t.carrier?.name ?? null })),
    },
  };
}

/** Lanes and carriers over budget this month. */
export async function buildOverBudgetFacts(shipperId: string) {
  const cur = periodOf('month');
  const m = await metrics(shipperId, cur.from, cur.to);
  return {
    period: cur.label,
    ...kpis(m),
    lanesOverBudget: m.byLane
      .filter((l) => l.budget && l.spend > l.budget)
      .map((l) => ({
        lane: l.lane,
        trips: l.trips,
        spend: rupees(l.spend),
        budget: rupees(l.budget),
        overByPct: Math.round(((l.spend - l.budget) / l.budget) * 100),
      })),
    carriersOverBudget: scorecard(m).filter((c) => c.vsBudgetPct != null && c.vsBudgetPct > 0),
  };
}

/** Carrier scorecard for the last 30 days against the 30 days before. */
export async function buildCarrierFacts(shipperId: string) {
  const now = Date.now();
  const [last30, before30] = await Promise.all([
    metrics(shipperId, new Date(now - 30 * DAY_MS), new Date(now + DAY_MS)),
    metrics(shipperId, new Date(now - 60 * DAY_MS), new Date(now - 30 * DAY_MS)),
  ]);
  const before = new Map(before30.scorecard.map((c) => [c.carrier, c]));
  return {
    period: 'Last 30 days compared with the 30 days before',
    carriers: last30.scorecard.map((c) => {
      const b = before.get(c.carrier);
      return {
        carrier: c.carrier,
        trips: c.trips,
        onTimePctNow: c.onTimePct,
        onTimePctBefore: b?.onTimePct ?? null,
        avgPodDaysNow: days1(c.avgPodDays),
        avgPodDaysBefore: days1(b?.avgPodDays ?? null),
        vsBudgetPctNow: c.vsBudgetPct,
        vsBudgetPctBefore: b?.vsBudgetPct ?? null,
      };
    }),
  };
}

/**
 * The whole AI prompt input: compact figures computed by fixed rules from this shipper's trip records.
 * No user names, phone numbers or emails are ever included.
 */
export async function buildFacts(shipperId: string) {
  const now = Date.now();
  const cur = periodOf('month');
  const prev = periodOf('last-month');
  const end = new Date(now + DAY_MS);
  const [thisM, lastM, last30, before30, pendingPods, cards, approvals] = await Promise.all([
    metrics(shipperId, cur.from, cur.to),
    metrics(shipperId, prev.from, prev.to),
    metrics(shipperId, new Date(now - 30 * DAY_MS), end),
    metrics(shipperId, new Date(now - 60 * DAY_MS), new Date(now - 30 * DAY_MS)),
    prisma.trip.findMany({ where: { shipperId, status: 'DELIVERED' }, select: { deliveredAt: true } }),
    prisma.rateCard.findMany({
      where: { shipperId, validTo: { not: null } },
      include: { carrier: { select: { name: true } } },
    }),
    listApprovals(shipperId),
  ]);

  const before = new Map(before30.scorecard.map((c) => [c.carrier, c]));
  const ages = pendingPods.map((t) => (t.deliveredAt ? (now - t.deliveredAt.getTime()) / DAY_MS : 0));
  const kinds: Record<string, number> = {};
  for (const a of approvals) kinds[a.kind] = (kinds[a.kind] ?? 0) + 1;

  return {
    thisMonth: { period: cur.label, ...kpis(thisM) },
    lastMonth: { period: prev.label, ...kpis(lastM) },
    byLane: thisM.byLane.slice(0, 8).map((l) => ({
      lane: l.lane,
      trips: l.trips,
      spend: rupees(l.spend),
      budget: l.budget ? rupees(l.budget) : null,
      overBudgetPct: l.budget ? Math.round(((l.spend - l.budget) / l.budget) * 100) : null,
    })),
    scorecardThisMonth: scorecard(thisM),
    scorecardLast30Days: last30.scorecard.map((c) => ({
      carrier: c.carrier,
      trips: c.trips,
      onTimePctNow: c.onTimePct,
      onTimePctBefore: before.get(c.carrier)?.onTimePct ?? null,
      avgPodDays: days1(c.avgPodDays),
      vsBudgetPct: c.vsBudgetPct,
    })),
    podsPending: { count: pendingPods.length, oldestDeliveredDaysAgo: ages.length ? days1(Math.max(...ages)) : null },
    rateCardsExpiring: cards
      .filter(expiringSoon)
      .map((c) => ({ carrier: c.carrier.name, daysToExpiry: daysToExpiry(c)! }))
      .sort((a, b) => a.daysToExpiry - b.daysToExpiry),
    pendingApprovals: {
      count: approvals.length,
      byKind: kinds,
      oldestDaysAgo: approvals.length
        ? days1(Math.max(...approvals.map((a) => (now - a.createdAt.getTime()) / DAY_MS)))
        : null,
    },
  };
}
