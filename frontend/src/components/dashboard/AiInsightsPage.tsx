'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { AllInsights, type HistFilter } from '@/components/insights/AllInsights';
import { InsightDrawer } from '@/components/insights/InsightDrawer';
import { SEVERITY_UI, when } from '@/components/insights/InsightFeedParts';
import { impactOf } from '@/components/insights/insightImpact';
import {
  BarTrend,
  ChartCard,
  compactRupees,
  Donut,
  HBarList,
  Ico,
  KpiCard,
  LineTrend,
  MiniTable,
} from '@/components/insights/InsightCharts';
import type { AiQuestion } from '@/types/dashboard.types';
import type {
  CarrierIntelligence,
  InsightItem,
  IntelligencePeriod,
  ShipperIntelligence,
} from '@/types/intelligence.types';
import { Sparkle } from './AiInsightParts';

const PERIODS: { id: IntelligencePeriod; label: string; vs: string }[] = [
  { id: 'month', label: 'This month', vs: 'last month' },
  { id: 'last-month', label: 'Last month', vs: 'the month before' },
  { id: '90d', label: '90 days', vs: 'the 90 days before' },
];

const IST = 'Asia/Kolkata';
const day = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-IN', { ...o, timeZone: IST });

/** "1 – 30 Dec 2026" (or both months when the range crosses one). The period's end is exclusive. */
function rangeText(from: string, to: string) {
  const a = new Date(from);
  const b = new Date(new Date(to).getTime() - 1);
  const sameMonth = day(a, { month: 'short', year: 'numeric' }) === day(b, { month: 'short', year: 'numeric' });
  return sameMonth
    ? `${day(a, { day: 'numeric' })} – ${day(b, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : `${day(a, { day: 'numeric', month: 'short' })} – ${day(b, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

const stamp = (iso: string) =>
  `${day(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric' })}, ${new Date(iso).toLocaleTimeString(
    'en-IN',
    {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: IST,
    },
  )}`;

/** Severity pill: icon and word, so colour is never the only signal. */
function SeverityPill({ i }: { i: InsightItem }) {
  const high = i.severity === 'CRITICAL' || i.severity === 'HIGH';
  const cls = high
    ? 'bg-tone-danger-bg text-tone-danger'
    : i.severity === 'MEDIUM'
      ? 'bg-tone-action-bg text-tone-action'
      : 'bg-tone-neutral-bg text-tone-neutral';
  return (
    <span
      className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ${cls}`}
    >
      <Ico name={high ? 'info' : i.severity === 'MEDIUM' ? 'info' : 'shield'} size={14} />
      {SEVERITY_UI[i.severity].label}
    </span>
  );
}

function Attention({
  items,
  loading,
  error,
  reload,
  onView,
  allHref,
}: {
  items: InsightItem[];
  loading: boolean;
  error: boolean;
  reload: () => void;
  onView: (i: InsightItem) => void;
  allHref: string;
}) {
  return (
    <section aria-labelledby="attention" className="rounded-card border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <h2 id="attention" className="text-lg font-semibold">
          Insights needing attention
        </h2>
        <Link
          href={allHref}
          className="inline-flex min-h-[36px] touch:min-h-[44px] items-center text-sm font-semibold text-brand-dark hover:underline"
        >
          View all insights <span aria-hidden="true">&nbsp;→</span>
        </Link>
      </div>
      {loading && (
        <div className="px-4 pb-4">
          <Skeleton lines={3} />
        </div>
      )}
      {error && (
        <p className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4 text-sm text-ink-muted">
          Insights could not be loaded.
          <Button size="sm" variant="secondary" onClick={reload}>
            Try again
          </Button>
        </p>
      )}
      {!loading && !error && items.length === 0 && (
        <p className="px-4 pb-4 text-sm">
          <span className="font-semibold text-tone-success">All clear.</span>{' '}
          <span className="text-ink-muted">No open issues were found in your data right now.</span>
        </p>
      )}
      {items.length > 0 && (
        <ul className="m-0 list-none p-0">
          {items.map((i) => (
            <li
              key={i.id}
              className="grid grid-cols-1 items-center gap-x-4 gap-y-2 border-t border-line-faint px-4 py-3 md:grid-cols-[96px_minmax(0,1.7fr)_minmax(0,1fr)_auto]"
            >
              <div>
                <SeverityPill i={i} />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold leading-snug">{i.title}</h3>
                <p className="truncate text-xs text-ink-muted" title={i.whatHappened}>
                  {i.whatHappened}
                </p>
              </div>
              <p className="flex min-w-0 items-center gap-2 text-xs md:border-l md:border-line md:pl-4">
                <Ico name="trend" size={16} className="text-ink-muted" />
                <span className="min-w-0">
                  <span className="font-semibold">Impact:</span> <span className="text-ink-soft">{impactOf(i)}</span>
                </span>
              </p>
              <Button variant="secondary" onClick={() => onView(i)} aria-label={`View details and actions: ${i.title}`}>
                View details <span aria-hidden="true">&nbsp;→</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const lastN = <T,>(xs: T[], n: number) => xs.slice(-n);

function ShipperBody({ d, vs, middle }: { d: ShipperIntelligence; vs: string; middle: ReactNode }) {
  const b = d.trends.buckets;
  const sb = d.operational.statusBreakdown;
  const spendTotal = d.financial.spend.current ?? 0;
  const onTime = b.map((x) => x.onTimePct).filter((v): v is number => v != null);
  const lo = Math.floor(Math.min(...onTime, 95) / 20) * 20;
  const carriers = d.operational.carrierChanges
    .filter((c) => c.onTimePct != null)
    .sort((x, y) => y.onTimePct! - x.onTimePct!)
    .slice(0, 4);
  const lanes = d.financial.lanes.slice(0, 5);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard
          icon="truck"
          tint="teal"
          label="Shipments"
          value={d.kpis.shipments.current?.toLocaleString('en-IN') ?? '—'}
          cmp={d.kpis.shipments}
          vs={vs}
          spark={b.map((x) => x.shipments)}
        />
        <KpiCard
          icon="clock"
          tint="blue"
          label="On-time delivery"
          value={d.kpis.onTimePct.current == null ? '—' : `${d.kpis.onTimePct.current}%`}
          cmp={d.kpis.onTimePct}
          pct
          vs={vs}
          spark={b.map((x) => x.onTimePct)}
        />
        <KpiCard
          icon="coins"
          tint="green"
          label="Freight awarded"
          value={compactRupees(d.kpis.spend.current)}
          cmp={d.kpis.spend}
          better="down"
          vs={vs}
          spark={b.map((x) => x.spend)}
        />
        <KpiCard
          icon="alert"
          tint="red"
          label="At-risk shipments"
          value={String(d.kpis.attentionParts.delayedOrAtRisk)}
          vs={vs}
          note={
            <span className="text-xs font-semibold text-tone-danger">{d.operational.delayed} high priority</span>
          }
        />
      </div>

      {middle}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <ChartCard title="Shipment volume trend" icon="bars">
          <BarTrend
            caption="Shipments created per month"
            data={b.map((x) => ({ label: x.label, value: x.shipments }))}
          />
        </ChartCard>
        <ChartCard
          title="On-time delivery trend"
          icon="trend"
          legend={
            <span className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-0.5 w-4 bg-brand" /> On-time delivery
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-ink-muted" /> Target (95%)
              </span>
            </span>
          }
        >
          <LineTrend
            caption="On-time delivery by month, in percent."
            data={b.map((x) => ({ label: x.label, value: x.onTimePct }))}
            format={(v) => `${Math.round(v * 10) / 10}%`}
            axisFormat={(v) => `${Math.round(v)}%`}
            target={95}
            domain={[lo, 100]}
          />
        </ChartCard>
        <ChartCard title="Freight spend trend" icon="trend">
          <LineTrend
            caption="Freight awarded by month."
            data={b.map((x) => ({ label: x.label, value: x.spend }))}
            format={compactRupees}
          />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <ChartCard title="Carrier performance (On-time delivery)" icon="list">
          <HBarList
            caption="On-time delivery by carrier"
            rows={carriers.map((c) => ({ label: c.carrier, value: c.onTimePct, text: `${c.onTimePct}%` }))}
          />
        </ChartCard>
        <ChartCard title="Shipment status breakdown" icon="donut">
          <Donut
            caption="Shipments in this period by status"
            centre={sb.total}
            unit={sb.total === 1 ? 'Shipment' : 'Shipments'}
            parts={[
              { label: 'Delivered', value: sb.delivered, color: 'text-tone-success' },
              { label: 'In transit', value: sb.inTransit, color: 'text-brand' },
              { label: 'Delayed', value: sb.delayed, color: 'text-tone-danger' },
              { label: 'Pending', value: sb.pending, color: 'text-attention' },
            ]}
          />
        </ChartCard>
        <ChartCard title="Top lanes by freight spend" icon="pin">
          <MiniTable
            caption="Top lanes by freight spend"
            head={['Lane', 'Freight spend', 'Share']}
            rows={lanes.map((l) => [
              l.lane,
              compactRupees(l.spend),
              spendTotal > 0 && l.spend != null ? `${Math.round((l.spend / spendTotal) * 100)}%` : '—',
            ])}
          />
        </ChartCard>
      </div>
    </>
  );
}

function CarrierBody({ d, vs, middle }: { d: CarrierIntelligence; vs: string; middle: ReactNode }) {
  const b = d.trends.buckets;
  const f = d.operational.fleet;
  const revTotal = d.financial.revenue.current ?? 0;
  const atRisk = d.operational.atRisk + d.operational.delayed;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard
          icon="truck"
          tint="teal"
          label="Trips won"
          value={d.kpis.trips.current?.toLocaleString('en-IN') ?? '—'}
          cmp={d.kpis.trips}
          vs={vs}
          spark={b.map((x) => x.trips)}
        />
        <KpiCard
          icon="clock"
          tint="blue"
          label="On-time"
          value={d.operational.onTimePct.current == null ? '—' : `${d.operational.onTimePct.current}%`}
          cmp={d.operational.onTimePct}
          pct
          vs={vs}
          spark={b.map((x) => x.onTimePct)}
        />
        <KpiCard
          icon="coins"
          tint="green"
          label="Revenue"
          value={compactRupees(d.kpis.revenue.current)}
          cmp={d.kpis.revenue}
          vs={vs}
          spark={b.map((x) => x.revenue)}
        />
        <KpiCard
          icon="alert"
          tint="red"
          label="At-risk trips"
          value={String(atRisk)}
          vs={vs}
          note={
            <span className="text-xs font-semibold text-tone-danger">
              {f.idleCount} truck{f.idleCount === 1 ? '' : 's'} idle
            </span>
          }
        />
      </div>

      {middle}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <ChartCard title="Trips trend" icon="bars">
          <BarTrend caption="Trips won per month" data={b.map((x) => ({ label: x.label, value: x.trips }))} />
        </ChartCard>
        <ChartCard title="On-time delivery trend" icon="trend">
          <LineTrend
            caption="On-time delivery by month, in percent."
            data={b.map((x) => ({ label: x.label, value: x.onTimePct }))}
            format={(v) => `${Math.round(v * 10) / 10}%`}
            axisFormat={(v) => `${Math.round(v)}%`}
            domain={[0, 100]}
          />
        </ChartCard>
        <ChartCard title="Revenue trend" icon="trend">
          <LineTrend
            caption="Agreed revenue by month."
            data={b.map((x) => ({ label: x.label, value: x.revenue }))}
            format={compactRupees}
          />
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <ChartCard title="Fleet status" icon="donut">
          <Donut
            caption="Trucks by status"
            centre={f.trucks}
            unit={f.trucks === 1 ? 'Truck' : 'Trucks'}
            parts={[
              { label: 'On trip', value: f.onTrip, color: 'text-brand' },
              { label: 'Available', value: Math.max(0, f.available - f.idleCount), color: 'text-tone-success' },
              { label: `Idle (${f.idleOverDays}+ days)`, value: f.idleCount, color: 'text-attention' },
              { label: 'Blocked (documents)', value: f.blockedByDocuments, color: 'text-tone-danger' },
            ]}
          />
        </ChartCard>
        <ChartCard title="Revenue by lane" icon="pin">
          <MiniTable
            caption="Revenue by lane"
            head={['Lane', 'Revenue', 'Share']}
            rows={d.financial.lanes
              .slice(0, 5)
              .map((l) => [
                l.lane,
                compactRupees(l.revenue),
                revTotal > 0 && l.revenue != null ? `${Math.round((l.revenue / revTotal) * 100)}%` : '—',
              ])}
          />
        </ChartCard>
        <ChartCard title="Fleet utilisation" icon="list">
          <HBarList
            caption="Fleet utilisation by month"
            rows={lastN(b, 6)
              .filter((x) => x.utilisationPct != null)
              .map((x) => ({ label: x.label, value: x.utilisationPct, text: `${x.utilisationPct}%` }))}
          />
        </ChartCard>
      </div>
    </>
  );
}

/**
 * AI insights for one desk. The page answers three questions in order: how are we doing (KPIs), what needs me
 * (top 3 insights, each opens a drawer where the shipper can act), and how it is trending (charts). Everything
 * else lives behind "View all insights" (`?view=all`). Our backend detects every insight and computes every
 * figure; the AI only words them.
 */
function AiInsightsInner({
  side,
  subtitle,
  questions,
  apiBase,
  targetHref,
}: {
  side: 'shipper' | 'carrier';
  subtitle: string;
  questions: AiQuestion[];
  /** `/insights` or `/carrier/insights`. */
  apiBase: string;
  targetHref: Record<string, string>;
}) {
  const toast = useToast();
  const showAll = useSearchParams().get('view') === 'all';
  const [period, setPeriod] = useState<IntelligencePeriod>('month');
  const [hist, setHist] = useState<HistFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selected, setSelected] = useState<InsightItem | null>(null);

  const feed = useApi<{ enabled: boolean; syncedAt: string | null; insights: InsightItem[] }>(`${apiBase}/feed`);
  const history = useApi<{ insights: InsightItem[] }>(showAll ? `${apiBase}/history?status=${hist}` : null);
  const intel = useApi<ShipperIntelligence | CarrierIntelligence>(
    `${apiBase}/intelligence?period=${period}&granularity=month`,
  );
  const fig = intel.data;
  const vs = PERIODS.find((p) => p.id === period)!.vs;

  const refresh = async () => {
    setRefreshing(true);
    intel.reload();
    try {
      feed.setData(await api(`${apiBase}/feed?refresh=1`));
      if (showAll) history.reload();
    } catch {
      feed.reload();
    } finally {
      setRefreshing(false);
    }
  };

  /** After an action in the drawer: the feed and the KPIs both move. */
  const changed = () => {
    feed.reload();
    intel.reload();
    if (showAll) history.reload();
  };

  const acknowledge = async (id: string) => {
    setBusyId(id);
    try {
      await api(`${apiBase}/records/${id}/acknowledge`, { method: 'POST' });
      toast({ tone: 'success', title: 'Insight acknowledged.' });
      setSelected((s) => (s?.id === id ? null : s));
      changed();
    } catch (err) {
      toast({ tone: 'error', title: err instanceof ApiError ? err.body.message : 'Could not acknowledge.' });
    } finally {
      setBusyId(null);
    }
  };

  const open = feed.data?.insights ?? [];
  const top3 = open
    .filter((i) => !i.positive)
    .sort((a, b) => SEVERITY_UI[a.severity].rank - SEVERITY_UI[b.severity].rank)
    .slice(0, 3);

  const base = side === 'shipper' ? '/' : '/carrier';

  const attention = (
    <Attention
      items={top3}
      loading={!feed.data && feed.loading}
      error={!feed.data && !!feed.error}
      reload={feed.reload}
      onView={setSelected}
      allHref={`${base}?view=all`}
    />
  );

  const body: ReactNode = fig ? (
    side === 'shipper' ? (
      <ShipperBody d={fig as ShipperIntelligence} vs={vs} middle={attention} />
    ) : (
      <CarrierBody d={fig as CarrierIntelligence} vs={vs} middle={attention} />
    )
  ) : (
    <>
      {intel.error ? (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5 text-sm text-ink-muted">
          These figures could not be loaded.
          <Button size="sm" variant="secondary" onClick={intel.reload}>
            Try again
          </Button>
        </Card>
      ) : (
        <Card className="p-5">
          <Skeleton lines={4} />
        </Card>
      )}
      {attention}
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      {/* 1. Header */}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold leading-tight">
            <Sparkle size={22} />
            AI Insights
          </h1>
          <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <label className="sr-only" htmlFor="insight-period">
            Reporting period
          </label>
          <select
            id="insight-period"
            value={period}
            onChange={(e) => setPeriod(e.target.value as IntelligencePeriod)}
            className="h-11 rounded-btn border border-line-strong bg-surface px-3 text-sm font-semibold"
          >
            {PERIODS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          {fig && (
            <span className="inline-flex items-center gap-1.5 text-sm text-ink-soft">
              <Ico name="calendar" size={16} className="text-ink-muted" />
              <span className="sr-only">Date range: </span>
              {rangeText(fig.period.from, fig.period.to)}
            </span>
          )}
          <Button variant="secondary" onClick={refresh} loading={refreshing}>
            <Ico name="refresh" size={16} />
            <span className="ml-1.5">Refresh</span>
          </Button>
          {feed.data?.syncedAt && (
            <span className="text-xs text-ink-muted">Last updated: {stamp(feed.data.syncedAt)}</span>
          )}
        </div>
      </div>

      {showAll ? (
        <>
          <div>
            <Link
              href={base}
              className="inline-flex min-h-[36px] touch:min-h-[44px] items-center text-sm font-semibold text-brand-dark hover:underline"
            >
              <span aria-hidden="true">←&nbsp;</span> Back to AI Insights
            </Link>
            <h2 className="text-lg font-semibold">All insights</h2>
          </div>
          <AllInsights
            feed={feed}
            history={history}
            hist={hist}
            onHist={setHist}
            questions={questions}
            apiBase={apiBase}
            targetHref={targetHref}
            busyId={busyId}
            onAcknowledge={acknowledge}
            onView={setSelected}
          />
        </>
      ) : (
        body
      )}

      <InsightDrawer
        item={selected}
        side={side}
        intel={fig ?? null}
        targetHref={targetHref}
        onClose={() => setSelected(null)}
        onChanged={changed}
        onAcknowledge={acknowledge}
        ackBusy={!!selected && busyId === selected.id}
      />
    </div>
  );
}

export function AiInsightsPage(props: React.ComponentProps<typeof AiInsightsInner>) {
  return (
    <Suspense fallback={<Skeleton lines={6} />}>
      <AiInsightsInner {...props} />
    </Suspense>
  );
}
