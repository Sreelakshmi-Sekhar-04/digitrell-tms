import { prisma } from '../../lib/prisma';
import { DAY_MS } from '../../constants/time.constants';
import { latestReasons } from '../trips/trip-reason.service';
import { listApprovals } from '../approvals/approval.service';
import { listActivity } from '../activity/activity.service';
import { getPolicy } from '../policies/policy.service';
import { classifyLive, exceptionRows, istDayBounds, pendingAwardTripIds, tripsToAward, type ExceptionType } from '../trips/trip-attention';
import { rateCardAlertsFor, setupSteps } from './insight.service';

/*
 * The shipper Home ("what needs my attention today?"): live counts, decisions, shipment exceptions and recent
 * activity in one response. Each section is computed on its own; if one fails its value is null and
 * `errors[section]` says so, so the page can show a retry card for that section only.
 * Counting rules live in trips/trip-attention.ts (classify). All data is scoped to the shipper's company.
 */

export type Priority = 'urgent' | 'high' | 'normal';
const RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2 };
const DECISION_LIMIT = 15;
const EXCEPTION_LIMIT = 5;
const ACTIVITY_LIMIT = 6;

type Group = 'AWARD' | 'PAYMENT' | 'CLAIM' | 'EXCEPTION' | 'RATE_CARD' | 'POD' | 'QUOTES_IN' | 'NO_QUOTES' | 'ALL_PASSED';
export interface HomeDecision {
  id: string;
  group: Group;
  priority: Priority;
  title: string;
  detail: string | null;
  ref: string;
  tripId: string | null;
  carrier: string | null;
  amount: number | null;
  /** Approval id when the row can be approved from Home. */
  approvalId: string | null;
  waitingSince: string | null;
  dueDate: string | null;
}

const hoursSince = (iso: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : 0);

/** Approvals: waiting over 2 days = urgent, over 1 day = high; an exception fix (truck on the road) is always urgent. */
function approvalPriority(kind: string, waitingH: number): Priority {
  if (kind === 'EXCEPTION' || waitingH > 48) return 'urgent';
  return waitingH > 24 ? 'high' : 'normal';
}

const HOUR_MS = 3_600_000;
const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const shortDay = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/**
 * Quote-stage work on this company's own trips (shipper sees carrier names and amounts here, as on the compare screen):
 *  - QUOTES_IN: a QUOTED row exists on a trip still open to award, with no AWARD approval pending (that one is an AWARD row).
 *  - NO_QUOTES: round still open, nothing quoted, closes within 2 h; or round over, nothing quoted, offers expired.
 *  - ALL_PASSED: round over, every carrier declined, nothing quoted.
 */
async function quoteStage(shipperId: string, awardPendingTripIds: Set<string>): Promise<HomeDecision[]> {
  const now = Date.now();
  const trips = await prisma.trip.findMany({
    where: {
      shipperId,
      carrierId: null,
      cancelledAt: null,
      status: { in: ['QUOTES_REQUESTED', 'QUOTES_RECEIVED'] },
      sourcingMode: { not: null },
    },
    select: {
      id: true,
      number: true,
      status: true,
      pickupDate: true,
      quoteDeadline: true,
      quotesClosedAt: true,
      createdAt: true,
      lane: { select: { origin: true, destination: true } },
      quotes: { select: { status: true, amount: true, quotedAt: true, offeredAt: true, carrier: { select: { name: true } } } },
    },
  });
  const items: HomeDecision[] = [];
  for (const t of trips) {
    const route = t.lane ? `${t.lane.origin} → ${t.lane.destination}` : null;
    const pickup = t.pickupDate ? `pickup ${shortDay(t.pickupDate)}` : null;
    const detail = [route, pickup].filter(Boolean).join(' · ') || null;
    const asked = t.quotes.filter((q) => q.status !== 'WITHDRAWN' && q.status !== 'QUEUED');
    const quoted = asked.filter((q) => q.status === 'QUOTED' && q.amount != null);
    const base = { detail, ref: t.number, tripId: t.id, approvalId: null, dueDate: null };

    if (quoted.length > 0) {
      if (awardPendingTripIds.has(t.id)) continue;
      const lowest = quoted.reduce((m, q) => (Number(q.amount) < Number(m.amount) ? q : m));
      const toPickup = t.pickupDate ? t.pickupDate.getTime() - now : Infinity;
      const closed = !!t.quotesClosedAt || (!!t.quoteDeadline && t.quoteDeadline.getTime() < now);
      const first = quoted.map((q) => q.quotedAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
      items.push({
        ...base,
        id: `quotes:${t.id}`,
        group: 'QUOTES_IN',
        priority: toPickup <= 24 * HOUR_MS || closed ? 'urgent' : toPickup <= 48 * HOUR_MS ? 'high' : 'normal',
        title: `${t.number} · ${quoted.length} quote${quoted.length === 1 ? '' : 's'} · lowest ${inr(Number(lowest.amount))} (${lowest.carrier.name})`,
        carrier: lowest.carrier.name,
        amount: Number(lowest.amount),
        waitingSince: (first ?? t.createdAt).toISOString(),
      });
      continue;
    }
    if (t.status !== 'QUOTES_REQUESTED' || asked.length === 0) continue;
    const open = asked.some((q) => q.status === 'REQUESTED');
    const sent = asked.map((q) => q.offeredAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
    const waitingSince = (sent ?? t.createdAt).toISOString();
    if (open && !t.quotesClosedAt && t.quoteDeadline) {
      const left = t.quoteDeadline.getTime() - now;
      if (left > 2 * HOUR_MS) continue;
      const when = left <= 0 ? 'has closed' : left < HOUR_MS ? `closes in ${Math.max(1, Math.round(left / 60_000))} min` : `closes in ${Math.round(left / HOUR_MS)} h`;
      items.push({
        ...base,
        id: `noquotes:${t.id}`,
        group: 'NO_QUOTES',
        priority: 'urgent',
        title: `${t.number} ${when} · 0 of ${asked.length} carriers quoted`,
        carrier: null,
        amount: null,
        waitingSince,
      });
    } else if (!open && asked.some((q) => q.status === 'EXPIRED') && asked.every((q) => q.status === 'DECLINED' || q.status === 'EXPIRED')) {
      // Window passed and nobody answered in time: not ALL_PASSED (that needs every carrier to decline).
      items.push({
        ...base,
        id: `noquotes:${t.id}`,
        group: 'NO_QUOTES',
        priority: 'urgent',
        title: `${t.number} · quote window closed · 0 of ${asked.length} carrier${asked.length === 1 ? '' : 's'} quoted`,
        carrier: null,
        amount: null,
        waitingSince,
      });
    } else if (!open && asked.every((q) => q.status === 'DECLINED')) {
      items.push({
        ...base,
        id: `passed:${t.id}`,
        group: 'ALL_PASSED',
        priority: 'urgent',
        title: `${t.number} · all ${asked.length} carrier${asked.length === 1 ? '' : 's'} passed`,
        carrier: null,
        amount: null,
        waitingSince,
      });
    }
  }
  return items;
}

async function decisions(shipperId: string) {
  const [approvals, cards, delivered, invoices] = await Promise.all([
    listApprovals(shipperId),
    rateCardAlertsFor(shipperId),
    classifyLive(shipperId).then((all) => all.filter((c) => c.podPending)),
    prisma.invoice.findMany({
      where: { status: 'RECEIVED', trip: { shipperId } },
      select: { tripId: true, dueDate: true },
    }),
  ]);
  const due = new Map(invoices.map((i) => [i.tripId, i.dueDate]));
  const items: HomeDecision[] = [];

  const byKind: Record<string, number> = {};
  for (const a of approvals) {
    byKind[a.kind] = (byKind[a.kind] ?? 0) + 1;
    const dueDate = a.kind === 'PAYMENT' ? (due.get(a.tripId) ?? null) : null;
    let priority = approvalPriority(a.kind, hoursSince(a.createdAt.toISOString()));
    // An invoice past its due date is overdue; one due within 3 days is at least high.
    if (dueDate && dueDate.getTime() < Date.now()) priority = 'urgent';
    else if (dueDate && dueDate.getTime() - Date.now() < 3 * DAY_MS && priority === 'normal') priority = 'high';
    items.push({
      id: `approval:${a.id}`,
      group: a.kind as Group,
      priority,
      title: a.summary,
      detail: a.reason,
      ref: a.ref,
      tripId: a.tripId,
      carrier: null,
      amount: a.amount,
      approvalId: a.id,
      waitingSince: a.createdAt.toISOString(),
      dueDate: dueDate ? dueDate.toISOString() : null,
    });
  }
  for (const r of cards)
    items.push({
      id: `ratecard:${r.carrierId}`,
      group: 'RATE_CARD',
      priority: r.daysToExpiry <= 7 ? 'urgent' : r.daysToExpiry <= 14 ? 'high' : 'normal',
      title: `${r.carrier}'s rate card ends in ${r.daysToExpiry} day${r.daysToExpiry === 1 ? '' : 's'}`,
      detail: null,
      ref: r.carrier,
      tripId: null,
      carrier: r.carrier,
      amount: null,
      approvalId: null,
      waitingSince: null,
      dueDate: new Date(`${r.validTo}T00:00:00+05:30`).toISOString(),
    });
  for (const c of delivered) {
    // Waiting since the carrier uploaded the POD, not since delivery.
    const waitingSince = c.podUploadedAt != null ? new Date(c.podUploadedAt).toISOString() : null;
    const days = hoursSince(waitingSince) / 24;
    items.push({
      id: `pod:${c.t.id}`,
      group: 'POD',
      priority: days > 3 ? 'urgent' : days > 1 ? 'high' : 'normal',
      title: `${c.t.number} is delivered; review the POD`,
      detail: null,
      ref: c.t.number,
      tripId: c.t.id,
      carrier: c.t.carrier?.name ?? null,
      amount: null,
      approvalId: null,
      waitingSince,
      dueDate: null,
    });
  }
  items.push(...(await quoteStage(shipperId, await pendingAwardTripIds(shipperId))));
  // Urgent and overdue first, then the longest waiting.
  items.sort(
    (a, b) =>
      RANK[a.priority] - RANK[b.priority] ||
      (a.waitingSince ?? '9').localeCompare(b.waitingSince ?? '9') ||
      (a.dueDate ?? '9').localeCompare(b.dueDate ?? '9'),
  );
  return {
    count: items.length,
    approvalsCount: approvals.length,
    approvalsByKind: byKind,
    rateCardCount: cards.length,
    podsPending: delivered.length,
    items: items.slice(0, DECISION_LIMIT),
  };
}

async function todayAndExceptions(shipperId: string) {
  const { start, end } = istDayBounds();
  const [all, toAward, deliveredToday] = await Promise.all([
    classifyLive(shipperId),
    tripsToAward(shipperId),
    prisma.trip.count({
      where: { shipperId, status: { not: 'CANCELLED' }, deliveredAt: { gte: start, lt: end } },
    }),
  ]);
  const today = {
    inTransit: all.filter((c) => c.inTransit).length,
    movingAsExpected: all.filter((c) => c.movingAsExpected).length,
    toAward: toAward.length,
    toAwardClosingToday: toAward.filter(
      (t) => !t.quotesClosedAt && t.quoteDeadline && t.quoteDeadline.getTime() >= start.getTime() && t.quoteDeadline.getTime() < end.getTime(),
    ).length,
    arrivingToday: all.filter((c) => c.arrivingToday).length,
    deliveredToday,
    delayed: all.filter((c) => c.delayed).length,
    atRisk: all.filter((c) => c.atRisk).length,
    podsPending: all.filter((c) => c.podPending).length,
  };
  const rows = exceptionRows(all);
  const reasons = await latestReasons(rows.slice(0, EXCEPTION_LIMIT).map((c) => c.t.id));
  const exceptions = {
    total: rows.length,
    items: rows.slice(0, EXCEPTION_LIMIT).map((c) => ({
      tripId: c.t.id,
      number: c.t.number,
      origin: c.t.pickupAddress?.city ?? c.t.lane?.origin ?? null,
      destination: c.t.dropAddress?.city ?? c.t.lane?.destination ?? null,
      carrier: c.t.carrier?.name ?? null,
      types: c.types as ExceptionType[],
      expectedDelivery: c.due != null ? new Date(c.due).toISOString() : null,
      delayedByHours: c.hoursLate,
      /** Whole hours since the last tracking update; null = none received yet. */
      trackingStaleHours: c.staleHours,
      missingDocs: c.missingDocs,
      /** The carrier's latest reason or reported problem, in its own words; null = none yet. */
      carrierReason: reasons.get(c.t.id)?.carrier ?? null,
    })),
  };
  return { today, exceptions };
}

/** The last events of the activity log (shipment events only; location pings left out). */
async function recentActivity(shipperId: string) {
  const r = await listActivity(shipperId, { days: 7, page: 1 });
  return r.entries
    .filter((e) => e.record && e.action !== 'TRACK_LOCATION')
    .slice(0, ACTIVITY_LIMIT)
    .map((e) => ({ id: e.id, at: e.at.toISOString(), who: e.who, isPerson: e.isPerson, text: e.text, ref: e.record, tripId: e.tripId }));
}

async function safe<T>(errors: Record<string, string>, key: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    console.error(`[home] ${key} failed`, err);
    errors[key] = 'Could not load this section.';
    return null;
  }
}

export async function home(shipperId: string) {
  const errors: Record<string, string> = {};
  const [setup, core, dec, activity] = await Promise.all([
    safe(errors, 'setup', async () => {
      const [tripCount, policy] = await Promise.all([prisma.trip.count({ where: { shipperId } }), getPolicy(shipperId)]);
      return { firstTime: tripCount === 0, steps: await setupSteps(shipperId, policy.updatedById, tripCount) };
    }),
    safe(errors, 'today', () => todayAndExceptions(shipperId)),
    safe(errors, 'decisions', () => decisions(shipperId)),
    safe(errors, 'activity', () => recentActivity(shipperId)),
  ]);
  if (core == null) errors.exceptions = errors.today!;
  return {
    firstTime: setup?.firstTime ?? false,
    setup: setup?.steps ?? [],
    today: core?.today ?? null,
    exceptions: core?.exceptions ?? null,
    decisions: dec,
    activity,
    errors,
  };
}
