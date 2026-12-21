import { createHash } from 'crypto';
import type { InsightRecord, Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { aiConfigured, wordInsights, type Wording } from './ai-insights';

/**
 * Insight lifecycle shared by the shipper and carrier sides. Detectors (fixed rules over the company's own
 * records) return signals; this module keeps one record per issue, so the same unresolved issue never
 * appears twice, resolves records whose issue is gone, and reopens a resolved issue as recurring.
 */

export type Side = 'SHIPPER' | 'CARRIER';
export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type Unit = 'count' | 'pct' | 'rupees' | 'hours';

export interface Signal {
  code: string;
  /** What the issue is about ("all", a carrier, a lane, a truck); one record per code + entity. */
  entityKey?: string;
  category: string;
  severity: Severity;
  /** Good news rather than a problem. */
  positive?: boolean;
  metric: { label: string; value: string };
  comparison?: { label: string; current: number; previous: number; unit: Unit; better: 'up' | 'down' };
  facts: { label: string; value: string }[];
  /** For example "9 deliveries" or "14 offers"; null when the figure is a plain count. */
  sampleSize: string | null;
  period: string;
  target: string;
  /** Our template wording. rootCause only when the data shows one. */
  draft: Wording;
}

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const SYNC_GAP_MS = 10 * 60_000;
const REFRESH_GAP_MS = 60_000;
const lastSync = new Map<string, number>();
/** A run in progress per company and side; a second caller waits for it instead of reading half-written rows. */
const inFlight = new Map<string, Promise<void>>();

/** A trip changed (problem reported, reason added): both companies get fresh insights on their next request. */
export function markInsightsStale(...companyIds: (string | null | undefined)[]) {
  for (const id of companyIds) if (id) for (const side of ['SHIPPER', 'CARRIER']) lastSync.delete(`${side}:${id}`);
}

const fingerprintOf = (s: Signal) =>
  createHash('sha1')
    .update(JSON.stringify([s.severity, s.metric, s.comparison ?? null, s.facts, s.period]))
    .digest('hex');

const keyOf = (s: Signal) => `${s.code}:${s.entityKey ?? 'all'}`;

/**
 * Runs the detectors (at most every 10 minutes, or every minute on refresh), saves what changed and
 * resolves what is gone. Wording is only rewritten when an issue's figures changed.
 */
export async function syncInsights(o: {
  companyId: string;
  side: Side;
  refresh?: boolean;
  detect: () => Promise<Signal[]>;
  wordingPrompt: string;
}) {
  const key = `${o.side}:${o.companyId}`;
  const running = inFlight.get(key);
  if (running) return running;
  const since = Date.now() - (lastSync.get(key) ?? 0);
  if (since < (o.refresh ? REFRESH_GAP_MS : SYNC_GAP_MS)) return;
  lastSync.set(key, Date.now());
  const run = runSync(o)
    .catch((err) => {
      lastSync.delete(key); // try again on the next request
      throw err;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, run);
  return run;
}

async function runSync(o: { companyId: string; side: Side; detect: () => Promise<Signal[]>; wordingPrompt: string }) {
  const [signals, existing] = await Promise.all([
    o.detect(),
    prisma.insightRecord.findMany({ where: { companyId: o.companyId, side: o.side } }),
  ]);
  const byKey = new Map(existing.map((r) => [`${r.code}:${r.entityKey}`, r]));
  const now = new Date();

  // Only new, reopened or changed issues need wording.
  const changed = signals.filter((s) => {
    const r = byKey.get(keyOf(s));
    return !r || r.status === 'RESOLVED' || r.fingerprint !== fingerprintOf(s);
  });
  const words = await wordInsights(
    changed.map((s) => ({
      code: keyOf(s),
      figures: {
        metric: s.metric,
        comparison: s.comparison ?? null,
        facts: s.facts,
        sampleSize: s.sampleSize,
        period: s.period,
      },
      draft: s.draft,
    })),
    o.wordingPrompt,
  );

  const writes: Prisma.PrismaPromise<unknown>[] = [];
  for (const s of signals) {
    const r = byKey.get(keyOf(s));
    const fp = fingerprintOf(s);
    const metrics = {
      metric: s.metric,
      comparison: s.comparison ?? null,
      facts: s.facts,
      sampleSize: s.sampleSize,
      period: s.period,
      target: s.target,
    } as Prisma.InputJsonValue;
    const w = words.get(keyOf(s));
    const wording = w
      ? { title: w.wording.title, content: { ...w.wording } as Prisma.InputJsonValue, aiWritten: w.ai }
      : {};
    if (!r) {
      writes.push(
        prisma.insightRecord.create({
          data: {
            companyId: o.companyId,
            side: o.side,
            code: s.code,
            entityKey: s.entityKey ?? 'all',
            category: s.category,
            severity: s.severity,
            positive: !!s.positive,
            title: s.draft.title,
            content: { ...s.draft } as Prisma.InputJsonValue,
            ...wording,
            metrics,
            fingerprint: fp,
            firstDetectedAt: now,
            lastDetectedAt: now,
          },
        }),
      );
      continue;
    }
    const reopened = r.status === 'RESOLVED';
    // A worse severity puts an acknowledged issue back in front of the user.
    const escalated = SEVERITY_RANK[s.severity]! < SEVERITY_RANK[r.severity]!;
    writes.push(
      prisma.insightRecord.update({
        where: { id: r.id },
        data: {
          category: s.category,
          severity: s.severity,
          positive: !!s.positive,
          lastDetectedAt: now,
          ...(r.fingerprint !== fp || reopened ? { metrics, fingerprint: fp, ...wording } : {}),
          ...(reopened
            ? {
                status: 'NEW',
                recurrences: { increment: 1 },
                resolvedAt: null,
                acknowledgedAt: null,
                acknowledgedById: null,
              }
            : escalated && r.status === 'ACKNOWLEDGED'
              ? { status: 'NEW', acknowledgedAt: null, acknowledgedById: null }
              : {}),
        },
      }),
    );
  }
  // Issues no longer found are resolved automatically; the record stays as history.
  const live = new Set(signals.map(keyOf));
  const gone = existing
    .filter((r) => r.status !== 'RESOLVED' && !live.has(`${r.code}:${r.entityKey}`))
    .map((r) => r.id);
  if (gone.length)
    writes.push(
      prisma.insightRecord.updateMany({ where: { id: { in: gone } }, data: { status: 'RESOLVED', resolvedAt: now } }),
    );
  await prisma.$transaction(writes);
}

/** What the page shows for one record. RECURRING = a reopened issue that is not acknowledged yet. */
export function toDto(r: InsightRecord) {
  const m = r.metrics as Record<string, unknown>;
  const c = r.content as Record<string, unknown>;
  return {
    id: r.id,
    code: r.code,
    entityKey: r.entityKey,
    category: r.category,
    severity: r.severity as Severity,
    positive: r.positive,
    status: r.status === 'NEW' && r.recurrences > 0 ? 'RECURRING' : r.status,
    recurrences: r.recurrences,
    title: r.title,
    metric: m.metric,
    comparison: m.comparison ?? null,
    facts: m.facts ?? [],
    sampleSize: m.sampleSize ?? null,
    period: m.period ?? null,
    target: m.target ?? 'none',
    whatHappened: c.whatHappened ?? '',
    whyItMatters: c.whyItMatters ?? '',
    rootCause: c.rootCause ?? null,
    recommendation: c.recommendation ?? '',
    aiWritten: r.aiWritten,
    firstDetectedAt: r.firstDetectedAt,
    lastDetectedAt: r.lastDetectedAt,
    acknowledgedAt: r.acknowledgedAt,
    resolvedAt: r.resolvedAt,
  };
}

const bySeverity = (a: InsightRecord, b: InsightRecord) =>
  Number(a.positive) - Number(b.positive) ||
  SEVERITY_RANK[a.severity]! - SEVERITY_RANK[b.severity]! ||
  b.lastDetectedAt.getTime() - a.lastDetectedAt.getTime();

/** Open insights (new, recurring, acknowledged), problems first by severity, good news last. */
export async function openInsights(companyId: string, side: Side) {
  const rows = await prisma.insightRecord.findMany({
    where: { companyId, side, status: { in: ['NEW', 'ACKNOWLEDGED'] } },
  });
  return {
    enabled: aiConfigured(),
    syncedAt: lastSync.has(`${side}:${companyId}`)
      ? new Date(lastSync.get(`${side}:${companyId}`)!).toISOString()
      : null,
    insights: rows.sort(bySeverity).map(toDto),
  };
}

export const HISTORY_FILTERS = ['all', 'NEW', 'RECURRING', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type HistoryFilter = (typeof HISTORY_FILTERS)[number];

/** Every record of this company and side, newest activity first (max 100). */
export async function insightHistory(companyId: string, side: Side, filter: HistoryFilter) {
  const where: Prisma.InsightRecordWhereInput = { companyId, side };
  if (filter === 'NEW') Object.assign(where, { status: 'NEW', recurrences: 0 });
  if (filter === 'RECURRING') Object.assign(where, { status: 'NEW', recurrences: { gt: 0 } });
  if (filter === 'ACKNOWLEDGED' || filter === 'RESOLVED') where.status = filter;
  const rows = await prisma.insightRecord.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 100 });
  return { insights: rows.map(toDto) };
}

/** Marks an open insight as seen. Scoped to the caller's company and side, so no other tenant's record can match. */
export async function acknowledgeInsight(companyId: string, side: Side, id: string, userId: string) {
  const r = await prisma.insightRecord.findFirst({ where: { id, companyId, side } });
  if (!r) return null;
  if (r.status === 'RESOLVED') return toDto(r);
  const out = await prisma.insightRecord.update({
    where: { id: r.id },
    data: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date(), acknowledgedById: userId },
  });
  return toDto(out);
}
