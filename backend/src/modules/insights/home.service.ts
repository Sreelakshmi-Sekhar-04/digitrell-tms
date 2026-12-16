import { prisma } from '../../lib/prisma';
import { DAY_MS } from '../../constants/time.constants';
import { latestReasons } from '../trips/trip-reason.service';
import { listApprovals } from '../approvals/approval.service';
import { listActivity } from '../activity/activity.service';
import { getPolicy } from '../policies/policy.service';
import { classifyLive, exceptionRows, istDayBounds, type ExceptionType } from '../trips/trip-attention';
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

type Group = 'AWARD' | 'PAYMENT' | 'CLAIM' | 'EXCEPTION' | 'RATE_CARD' | 'POD';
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
    const waitingSince = c.t.deliveredAt?.toISOString() ?? null;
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
  const [all, deliveredToday] = await Promise.all([
    classifyLive(shipperId),
    prisma.trip.count({
      where: { shipperId, status: { not: 'CANCELLED' }, deliveredAt: { gte: start, lt: end } },
    }),
  ]);
  const today = {
    inTransit: all.filter((c) => c.inTransit).length,
    movingAsExpected: all.filter((c) => c.movingAsExpected).length,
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
