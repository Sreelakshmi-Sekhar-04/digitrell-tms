import { prisma } from '../../../lib/prisma';
import { DAY_MS } from '../../../constants/time.constants';
import { istDateTime } from '../../../utils/date.utils';
import { AGENTS } from '../../trips/trip.constants';
import { whatsappActor } from '../../driver/driver-actor';
import { ACTIVITY_RULES, type ActivityGroup } from './activity.constants';

export const PAGE = 50;
/** Most rows read for one view or export (the longest period is 90 days). */
const MAX_ROWS = 5000;
/** Audit rows are stamped by the database, award times by the app. */
const CLOCK_SLACK_MS = 60_000;

export interface ActivityFilter {
  q: string;
  who: 'all' | 'team' | 'others';
  type: 'all' | ActivityGroup;
  days: number;
}

/**
 * This carrier's log: what its own users did, plus shared shipment events on the shipments it won, from the award
 * onwards (an earlier carrier's events on a re-sourced shipment stay out). `invoices` is false for the traffic manager.
 */
export async function carrierActivity(carrierId: string, f: ActivityFilter, invoices: boolean) {
  const [trips, users, drivers] = await Promise.all([
    prisma.trip.findMany({
      where: { OR: [{ carrierId }, { quotes: { some: { carrierId, offeredAt: { not: null } } } }] },
      select: { id: true, number: true, carrierId: true, awardedAt: true },
    }),
    prisma.user.findMany({ where: { companyId: carrierId }, select: { id: true, name: true } }),
    prisma.driver.findMany({ where: { carrierId }, select: { id: true, name: true } }),
  ]);
  const tripOf = new Map(trips.map((t) => [t.id, t]));
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  // Truck assignment is logged under the company, not the person.
  nameOf.set(`carrier:${carrierId}`, 'Your team');
  // Its own drivers acting on WhatsApp (no user): the carrier's own people, by name.
  for (const d of drivers) nameOf.set(whatsappActor(d.id), d.name);
  const ownIds = [...nameOf.keys()];
  const wonIds = trips.filter((t) => t.carrierId === carrierId).map((t) => t.id);
  const actions = Object.entries(ACTIVITY_RULES).filter(
    ([, r]) => (invoices || !r.invoice) && (f.type === 'all' || r.group === f.type),
  );
  const own = { actor: { in: ownIds }, action: { in: actions.map(([a]) => a) } };
  const others = {
    actor: { notIn: ownIds },
    tripId: { in: wonIds },
    action: { in: actions.filter(([, r]) => r.shared).map(([a]) => a) },
  };
  const text = f.q.toUpperCase();

  const rows = await prisma.auditLog.findMany({
    where: {
      AND: [
        { OR: f.who === 'team' ? [own] : f.who === 'others' ? [others] : [own, others] },
        { OR: [{ actorType: null }, { actorType: { not: 'PLATFORM' } }] },
        { createdAt: { gte: new Date(Date.now() - f.days * DAY_MS) } },
        ...(text ? [{ tripId: { in: trips.filter((t) => t.number.includes(text)).map((t) => t.id) } }] : []),
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: MAX_ROWS + 1,
  });
  const truncated = rows.length > MAX_ROWS;

  // A claim withdrawn while still waiting for the shipper's own approval was never sent to the carrier, so its
  // withdrawal shows only if the claim was raised to the carrier (at any date).
  const claimKey = (l: (typeof rows)[number]) => `${l.tripId} ${(l.data as { claim?: string } | null)?.claim}`;
  const withdrawn = rows.filter((l) => l.action === 'CLAIM_WITHDRAWN');
  const raised = withdrawn.length
    ? await prisma.auditLog.findMany({
        where: { action: 'CLAIM_RAISED', tripId: { in: withdrawn.map((l) => l.tripId!) } },
      })
    : [];
  const sent = new Set(raised.map(claimKey));

  const entries = rows.slice(0, MAX_ROWS).flatMap((l) => {
    if (l.action === 'CLAIM_WITHDRAWN' && !sent.has(claimKey(l))) return [];
    const person = nameOf.get(l.actor);
    const trip = l.tripId ? tripOf.get(l.tripId) : undefined;
    if (!person && !(trip?.awardedAt && l.createdAt.getTime() >= trip.awardedAt.getTime() - CLOCK_SLACK_MS)) return [];
    return [
      {
        id: l.id,
        at: l.createdAt,
        // Shipper staff are never named.
        who: person ?? (AGENTS[l.actor] ? 'System' : 'Shipper side'),
        isPerson: !!person,
        action: l.action,
        text: ACTIVITY_RULES[l.action]!.text((l.data ?? {}) as Record<string, unknown>),
        record: trip?.number ?? null,
        tripId: trip?.id ?? null,
        // Only the carrier's own reasons, and why its invoice was queried.
        reason: person || l.action === 'INVOICE_QUERIED' ? l.reason : null,
      },
    ];
  });
  return { entries, truncated };
}

export const TRUNCATED_NOTE = `Only the newest ${MAX_ROWS.toLocaleString('en-IN')} log entries were read; older ones are left out. Choose a shorter period.`;

export function activityCsvRows({ entries, truncated }: Awaited<ReturnType<typeof carrierActivity>>) {
  return [
    ['Time (IST)', 'Who', 'Action', 'Record', 'Reason'],
    ...entries.map((e) => [istDateTime(e.at), e.who, e.text, e.record ?? '', e.reason ?? '']),
    ...(truncated ? [[TRUNCATED_NOTE]] : []),
  ];
}
