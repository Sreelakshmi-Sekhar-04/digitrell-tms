'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { timeIST } from '@/utils/date.utils';
import type { CarrierHomeRes } from '@/types/carrier.types';
import { greeting, lakh } from '@/utils/carrier.utils';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { AiInsightsPanel } from '@/components/dashboard/AiInsightsPanel';
import { CARRIER_TARGET_HREF } from '@/constants/carrier.insights';
import { ClearRow, SectionHead, Stat, StatGrid } from '@/components/dashboard/Stat';
import { Glyph } from '@/components/dashboard/Glyph';
import { ApprovalCard } from '@/components/carrier/ApprovalCard';

/** Carrier Home: my numbers, then what needs my OK; AI insights on the right. */
export default function CarrierHomePage() {
  const { user } = useAuth();
  const res = useApi<CarrierHomeRes>('/carrier/home');
  const first = user?.name.split(/\s+/)[0] ?? '';
  const d = res.data;
  const s = d?.stats;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight">
            {greeting()}, {first}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {!d
              ? 'Loading your day…'
              : d.approvalsCount
                ? `${d.approvalsCount} ${d.approvalsCount === 1 ? 'decision is' : 'decisions are'} waiting for you. Everything else is moving.`
                : 'Nothing needs your decision right now.'}
          </p>
        </div>
        <Link
          href="/carrier/shipments?tab=action"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-btn bg-brand px-[18px] text-sm font-semibold text-white hover:bg-brand-dark"
        >
          <Glyph name="inbox" />
          Open quote requests
        </Link>
      </div>

      {res.loading && !d && <Skeleton lines={5} />}
      {!d && !res.loading && (
        <Card>
          <EmptyState
            title="Couldn't load Home"
            action={
              <Button variant="secondary" onClick={res.reload}>
                Try again
              </Button>
            }
          >
            {res.error}
          </EmptyState>
        </Card>
      )}

      {d && s && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-4">
            <StatGrid label="Your numbers">
              <Stat
                icon="inbox"
                tint="teal"
                label="Quote requests open"
                value={String(s.openRequests.count)}
                note={
                  s.openRequests.firstClosesAt
                    ? `First closes ${timeIST(s.openRequests.firstClosesAt)}`
                    : 'None waiting'
                }
                tone={s.openRequests.count ? 'warn' : 'muted'}
              />
              <Stat
                icon="truck"
                tint="blue"
                label="Trucks free tomorrow"
                value={String(s.freeTomorrow.count)}
                note={`of ${s.freeTomorrow.of}, with valid documents`}
              />
              <Stat
                icon="receipt"
                tint="green"
                label="Unbilled after POD"
                value={lakh(s.unbilled.amount)}
                note={`${s.unbilled.trips} ${s.unbilled.trips === 1 ? 'shipment' : 'shipments'}`}
                tone={s.unbilled.trips ? 'warn' : 'muted'}
              />
              <Stat
                icon="percent"
                tint="purple"
                label="Average margin"
                value={s.margin.pct != null ? `${s.margin.pct}%` : '—'}
                note={`Floor ${s.margin.floorPct}%${s.margin.trips ? ` · ${s.margin.trips} shipments` : ''}`}
                tone={s.margin.pct != null && s.margin.pct >= s.margin.floorPct ? 'good' : 'warn'}
              />
            </StatGrid>

            <section aria-labelledby="ok-title" className="flex flex-col gap-2.5">
              <SectionHead
                id="ok-title"
                title="Needs your OK"
                href={d.approvalsCount > 3 ? '/carrier/approvals' : undefined}
                linkLabel={`See all ${d.approvalsCount}`}
              />
              {d.approvals.length === 0 ? (
                <ClearRow title="All clear">Truck swaps, invoices and other decisions appear here.</ClearRow>
              ) : (
                <div className="flex flex-col gap-3">
                  {d.approvals.map((x) => (
                    <ApprovalCard key={x.id} a={x} />
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-card border border-line bg-white px-4 py-3">
                <div className="flex items-baseline gap-3">
                  <span className="text-[13px] text-ink-muted">Invoices waiting for payment</span>
                  <span className="tabular font-display text-xl font-bold">{lakh(s.unpaid.amount)}</span>
                </div>
                <span className="text-xs text-ink-muted">
                  {s.unpaid.trips} {s.unpaid.trips === 1 ? 'invoice' : 'invoices'} · {s.onRoad}{' '}
                  {s.onRoad === 1 ? 'shipment' : 'shipments'} on the road
                </span>
              </div>
            </section>
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <AiInsightsPanel
              endpoint="/carrier/insights/ai"
              targetHref={CARRIER_TARGET_HREF}
              pageHref="/carrier/ai-insights"
            />
          </div>
        </div>
      )}
    </div>
  );
}
