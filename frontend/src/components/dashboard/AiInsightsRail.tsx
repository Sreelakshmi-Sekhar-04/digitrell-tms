'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { useToast } from '@/components/ui/Toast';
import { InsightDrawer } from '@/components/insights/InsightDrawer';
import { SEVERITY_UI } from '@/components/insights/InsightFeedParts';
import { compactRupees } from '@/components/insights/InsightCharts';
import { SectionError, SectionSkeleton } from '@/components/dashboard/HomeParts';
import { Sparkle, SHIPPER_TARGET_HREF, TARGET_LABEL } from '@/components/dashboard/AiInsightParts';
import { CARRIER_TARGET_HREF } from '@/constants/carrier.insights';
import type {
  CarrierIntelligence,
  InsightFeed,
  InsightItem,
  InsightSeverity,
  ShipperIntelligence,
} from '@/types/intelligence.types';

/**
 * Insight kinds left out of the rail because Needs your action already lists them: approvals waiting
 * (APPROVALS_WAITING, CLAIMS_OPEN, EXCEPTIONS_OPEN), a POD waiting for review (PODS_PENDING) and a rate card
 * expiring (RATE_CARDS_EXPIRING). They stay reachable through /?insight=<id>.
 */
const SHIPPER_DUPLICATES = new Set([
  'APPROVALS_WAITING',
  'CLAIMS_OPEN',
  'EXCEPTIONS_OPEN',
  'PODS_PENDING',
  'RATE_CARDS_EXPIRING',
]);

/**
 * Carrier: left out because a Home card already lists them: delayed and at-risk trips (Shipments that may not
 * arrive on time) and driver advances waiting (Needs your OK). They stay reachable through /carrier?insight=<id>.
 */
const CARRIER_DUPLICATES = new Set(['DELAYED_TRIPS', 'AT_RISK_TRIPS', 'ADVANCES_WAITING', 'PODS_PENDING']);

export type RailSide = 'shipper' | 'carrier';
const SIDE = {
  shipper: {
    api: '/insights',
    targets: SHIPPER_TARGET_HREF,
    duplicates: SHIPPER_DUPLICATES,
    blurb: 'Patterns and risks found across your shipments',
    reports: '/reports',
  },
  carrier: {
    api: '/carrier/insights',
    targets: CARRIER_TARGET_HREF,
    duplicates: CARRIER_DUPLICATES,
    blurb: 'Patterns and risks found across your loads and fleet',
    reports: '/carrier/reports',
  },
} as const;

type Level = 'High' | 'Medium' | 'Low';
const levelOf = (s: InsightSeverity): Level => (s === 'CRITICAL' || s === 'HIGH' ? 'High' : s === 'MEDIUM' ? 'Medium' : 'Low');
const FILTERS = ['All', 'High', 'Medium', 'Low'] as const;
type Filter = (typeof FILTERS)[number];

const PILL: Record<Level, string> = {
  High: 'bg-tone-danger-bg text-tone-danger',
  Medium: 'bg-tone-action-bg text-tone-action',
  Low: 'bg-tone-neutral-bg text-tone-neutral',
};

/** Small sparkline: the last points of a series, scaled to its own range. Null points are skipped. */
function Spark({ data, bad, label }: { data: (number | null)[]; bad?: boolean; label: string }) {
  const pts = data.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v != null);
  if (pts.length < 2) return <span className="h-[26px] w-[100px]" aria-hidden="true" />;
  const lo = Math.min(...pts.map((p) => p.v));
  const hi = Math.max(...pts.map((p) => p.v));
  const x = (i: number) => (i / Math.max(1, data.length - 1)) * 98 + 1;
  const y = (v: number) => (hi === lo ? 13 : 24 - ((v - lo) / (hi - lo)) * 22);
  return (
    <svg width="100" height="26" viewBox="0 0 100 26" role="img" aria-label={label} className="shrink-0">
      <polyline
        fill="none"
        stroke={bad ? '#9F1D1D' : '#0E6B7A'}
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={pts.map((p) => `${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')}
      />
    </svg>
  );
}

function Delta({ cur, prev, pp, better = 'up' }: { cur: number | null; prev: number | null; pp?: boolean; better?: 'up' | 'down' }) {
  if (cur == null || prev == null) return null;
  const diff = cur - prev;
  if (diff === 0) return <span className="text-[11px] text-ink-muted">no change</span>;
  const up = diff > 0;
  const good = better === 'up' ? up : !up;
  const text = pp ? `${Math.abs(Math.round(diff * 10) / 10)} pp` : prev === 0 ? 'new' : `${Math.abs(Math.round((diff / prev) * 100))}%`;
  return (
    <span className={`text-[11px] font-semibold ${good ? 'text-tone-success' : 'text-tone-danger'}`}>
      {up ? '▲' : '▼'} {text}
    </span>
  );
}

type MonthRow = { label: string; value: string; delta: React.ReactNode; spark: (number | null)[]; bad: boolean };

function carrierRows(d: CarrierIntelligence): MonthRow[] {
  const b = d.trends.buckets;
  const k = d.kpis;
  return [
    {
      label: 'Trips',
      value: k.trips.current?.toLocaleString('en-IN') ?? '—',
      delta: <Delta cur={k.trips.current} prev={k.trips.previous} />,
      spark: b.map((x) => x.trips),
      bad: false,
    },
    {
      label: 'Revenue',
      value: compactRupees(k.revenue.current),
      delta: <Delta cur={k.revenue.current} prev={k.revenue.previous} />,
      spark: b.map((x) => x.revenue),
      bad: false,
    },
    {
      label: 'Truck utilisation',
      value: k.utilisationPct.current == null ? '—' : `${k.utilisationPct.current}%`,
      delta: <Delta cur={k.utilisationPct.current} prev={k.utilisationPct.previous} pp />,
      spark: b.map((x) => x.utilisationPct),
      bad:
        k.utilisationPct.current != null &&
        k.utilisationPct.previous != null &&
        k.utilisationPct.current < k.utilisationPct.previous,
    },
  ];
}

function shipperRows(d: ShipperIntelligence): MonthRow[] {
  const b = d.trends.buckets;
  const k = d.kpis;
  return [
    {
      label: 'Shipments',
      value: k.shipments.current?.toLocaleString('en-IN') ?? '—',
      delta: <Delta cur={k.shipments.current} prev={k.shipments.previous} />,
      spark: b.map((x) => x.shipments),
      bad: false,
    },
    {
      label: 'On-time delivery',
      value: k.onTimePct.current == null ? '—' : `${k.onTimePct.current}%`,
      delta: <Delta cur={k.onTimePct.current} prev={k.onTimePct.previous} pp />,
      spark: b.map((x) => x.onTimePct),
      bad: k.onTimePct.current != null && k.onTimePct.previous != null && k.onTimePct.current < k.onTimePct.previous,
    },
    {
      label: 'Freight awarded',
      value: compactRupees(k.spend.current),
      delta: <Delta cur={k.spend.current} prev={k.spend.previous} better="down" />,
      spark: b.map((x) => x.spend),
      bad: false,
    },
  ];
}

function MonthCompare({ rows, reportsHref }: { rows: MonthRow[]; reportsHref: string }) {
  return (
    <div className="shrink-0 rounded-card border border-line bg-white px-3.5 py-3">
      <h3 className="mb-2 text-[13px] font-semibold">
        This month <span className="font-normal text-ink-muted">vs last month</span>
      </h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-2.5">
            <div>
              <div className="text-[11px] text-ink-muted">{r.label}</div>
              <span className="text-[14px] font-bold">{r.value}</span> {r.delta}
            </div>
            <Spark data={r.spark} bad={r.bad} label={`${r.label} by month`} />
          </li>
        ))}
      </ul>
      <Link href={reportsHref} className="mt-2.5 inline-flex min-h-[32px] items-center text-[12.5px] font-semibold text-brand-dark hover:underline">
        Full trends in Reports <span aria-hidden="true">&nbsp;→</span>
      </Link>
    </div>
  );
}

function Rail({ side }: { side: RailSide }) {
  const cfg = SIDE[side];
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const insightParam = useSearchParams().get('insight');
  const feed = useApi<InsightFeed>(`${cfg.api}/feed`);
  const intel = useApi<ShipperIntelligence | CarrierIntelligence>(
    `${cfg.api}/intelligence?period=month&granularity=month`,
  );
  const [filter, setFilter] = useState<Filter>('All');
  const [selected, setSelected] = useState<InsightItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const all = feed.data?.insights ?? [];

  // /?insight=<id> opens the drawer once the feed is in (any open insight, even one the rail leaves out).
  useEffect(() => {
    if (!insightParam || !feed.data) return;
    const hit = feed.data.insights.find((i) => i.id === insightParam);
    if (hit) setSelected(hit);
  }, [insightParam, feed.data]);

  const close = () => {
    setSelected(null);
    if (insightParam) router.replace(pathname, { scroll: false });
  };

  const changed = () => {
    feed.reload();
    intel.reload();
  };

  const acknowledge = async (id: string) => {
    setBusyId(id);
    try {
      await api(`${cfg.api}/records/${id}/acknowledge`, { method: 'POST' });
      toast({ tone: 'success', title: 'Insight acknowledged.' });
      if (selected?.id === id) close();
      changed();
    } catch (err) {
      toast({ tone: 'error', title: err instanceof ApiError ? err.body.message : 'Could not acknowledge.' });
    } finally {
      setBusyId(null);
    }
  };

  const open = all
    .filter((i) => !i.positive && !cfg.duplicates.has(i.code))
    .sort((a, b) => SEVERITY_UI[a.severity].rank - SEVERITY_UI[b.severity].rank);
  const counts: Record<Filter, number> = { All: open.length, High: 0, Medium: 0, Low: 0 };
  open.forEach((i) => counts[levelOf(i.severity)]++);
  const list = open.filter((i) => filter === 'All' || levelOf(i.severity) === filter);
  const selectedIdx = selected ? list.findIndex((i) => i.id === selected.id) : -1;

  let body: React.ReactNode;
  if (!feed.data && feed.loading) {
    body = <SectionSkeleton title="AI insights" lines={4} />;
  } else if (!feed.data && feed.error) {
    body = <SectionError title="AI insights" onRetry={feed.reload} />;
  } else {
    body = (
      <section aria-labelledby="ai-rail-title" className="flex min-h-0 flex-col rounded-card border border-line bg-white">
        <div className="shrink-0 rounded-t-card border-b border-line-faint bg-gradient-to-r from-[#F4F1FE] to-white px-3.5 py-3">
          <h2 id="ai-rail-title" className="flex items-center gap-2 text-[15px] font-semibold">
            <Sparkle size={16} />
            AI insights <span className="font-normal text-ink-muted">· {open.length} open</span>
          </h2>
          <p className="mt-1 text-[12px] text-ink-muted">{cfg.blurb}</p>
          <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Filter by severity">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => {
                  setFilter(f);
                  listRef.current?.scrollTo({ top: 0 });
                }}
                className={`min-h-[32px] rounded-full border px-2.5 text-[12px] font-semibold ${
                  filter === f ? 'border-brand bg-brand-soft text-brand' : 'border-line bg-white text-ink-muted hover:border-line-strong'
                }`}
              >
                {f} {counts[f]}
              </button>
            ))}
          </div>
        </div>

        {list.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-ink-muted">
            <span className="font-semibold text-tone-success">All clear.</span>{' '}
            {filter === 'All' ? 'No open insights right now.' : `No ${filter.toLowerCase()} insights open.`}
          </p>
        ) : (
          <ul ref={listRef} className="m-0 max-h-[520px] min-h-0 list-none overflow-y-auto p-0 xl:max-h-none">
            {list.map((i) => {
              const lvl = levelOf(i.severity);
              const href = cfg.targets[i.target];
              return (
                <li
                  key={i.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`${i.title}. Problem and fix`}
                  onClick={() => setSelected(i)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault();
                      setSelected(i);
                    }
                  }}
                  className={`cursor-pointer border-b border-line-faint px-3.5 py-3 outline-offset-[-2px] last:border-b-0 hover:bg-brand-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${
                    selected?.id === i.id ? 'bg-brand-soft shadow-[inset_3px_0_0_#0E6B7A]' : ''
                  }`}
                >
                  <span className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-bold ${PILL[lvl]}`}>
                    {SEVERITY_UI[i.severity].label}
                  </span>
                  <h3 className="mb-0.5 mt-1.5 text-[13.5px] font-semibold leading-snug">{i.title}</h3>
                  <p className="line-clamp-1 text-[12px] text-ink-muted" title={i.whatHappened}>
                    {i.whatHappened}
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    {href && (
                      <Link
                        href={href}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex min-h-[32px] items-center rounded-lg bg-brand px-2.5 text-[12px] font-semibold text-white hover:bg-brand-dark"
                      >
                        {TARGET_LABEL[i.target] ?? 'Open'}
                      </Link>
                    )}
                    <span className="ml-auto text-[12px] font-semibold text-brand-dark">Problem &amp; fix →</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

      </section>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-3 xl:absolute xl:inset-0">
        {body}
        {intel.data && (
          <MonthCompare
            rows={side === 'shipper' ? shipperRows(intel.data as ShipperIntelligence) : carrierRows(intel.data as CarrierIntelligence)}
            reportsHref={cfg.reports}
          />
        )}
      </div>
      <InsightDrawer
        item={selected}
        side={side}
        intel={intel.data}
        targetHref={cfg.targets}
        onClose={close}
        onChanged={changed}
        onAcknowledge={acknowledge}
        ackBusy={!!selected && busyId === selected.id}
        position={selectedIdx >= 0 ? { index: selectedIdx, total: list.length } : null}
        onStep={(dir) => setSelected(list[(selectedIdx + dir + list.length) % list.length] ?? null)}
      />
    </>
  );
}

/**
 * AI insights rail on Home. At xl it is exactly as tall as the left column: the content sits in an absolutely
 * positioned wrapper (so it never adds height) and only the insight list scrolls. Below xl it stacks, with the
 * list in a 520px scroll box.
 */
export function AiInsightsRail({ side = 'shipper' }: { side?: RailSide }) {
  return (
    <aside aria-label="AI insights" className="relative xl:min-h-[620px]">
      <Suspense fallback={<SectionSkeleton title="AI insights" lines={4} />}>
        <Rail side={side} />
      </Suspense>
    </aside>
  );
}
