'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { timeIST } from '@/utils/date.utils';
import type { CarrierApproval, CarrierHomeRes } from '@/types/carrier.types';
import { greeting, lakh } from '@/utils/carrier.utils';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { AiInsightsPanel } from '@/components/dashboard/AiInsightsPanel';
import { CARRIER_TARGET_HREF } from '@/constants/carrier.insights';
import { Stat, StatGrid } from '@/components/dashboard/Stat';
import { Glyph, type GlyphName, type Tint } from '@/components/dashboard/Glyph';
import { DecisionGroup } from '@/components/dashboard/DecisionsCard';
import { DecisionShell, outlineBtn } from '@/components/dashboard/DecisionShell';
import { ApprovalCard } from '@/components/carrier/ApprovalCard';

const KIND_LOOK: Record<string, { icon: GlyphName; tint: Tint; group: string }> = {
  INVOICE: { icon: 'receipt', tint: 'teal', group: 'Invoice approval' },
  DRIVER_ADVANCE: { icon: 'coins', tint: 'orange', group: 'Driver advance approval' },
};
const OTHER = { icon: 'alert' as GlyphName, tint: 'blue' as Tint, group: 'Other decisions' };

/** Carrier Home, same layout as the shipper's: header, 4 tiles, what needs your OK (grouped), AI insights. */
export default function CarrierHomePage() {
  const { user } = useAuth();
  const res = useApi<CarrierHomeRes>('/carrier/home');
  const first = user?.name.split(/\s+/)[0] ?? '';
  const d = res.data;
  const s = d?.stats;

  const decided = () => {
    res.reload();
    window.dispatchEvent(new Event('dtms:approvals-changed'));
  };

  const groups = new Map<string, CarrierApproval[]>();
  for (const a of d?.approvals ?? []) {
    const k = a.kind && KIND_LOOK[a.kind] ? a.kind : 'OTHER';
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight">
            {greeting()}, {first}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Here is your trip and fleet overview for today.{' '}
            {d &&
              (d.approvalsCount
                ? `${d.approvalsCount} ${d.approvalsCount === 1 ? 'decision is' : 'decisions are'} waiting for you.`
                : 'Nothing needs your decision right now.')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Link
            href="/carrier/shipments?tab=action"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-btn bg-brand px-[18px] text-sm font-semibold text-white hover:bg-brand-dark"
          >
            <Glyph name="inbox" />
            Open quote requests
          </Link>
        </div>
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
        <>
          {d.requests?.length > 0 && (
            <section
              aria-labelledby="offers-title"
              data-testid="home-offers"
              className="rounded-card border border-[#B9D9EE] bg-tone-progress-bg"
            >
              <h2 id="offers-title" className="px-4 pt-3.5 text-[17px] font-semibold text-[#0B3F60]">
                New load offers waiting for your answer ({s.openRequests.count})
              </h2>
              <ul className="divide-y divide-[#B9D9EE]/60 px-4 pb-1.5">
                {d.requests.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <span>
                      <strong>{r.number}</strong> · {r.origin ?? '—'} → {r.destination ?? '—'}
                      {r.truckType ? `, ${r.truckType}` : ''}
                      {r.respondBy ? ` — reply by ${timeIST(r.respondBy)}` : ''}
                    </span>
                    <Link
                      href={`/carrier/shipments/${r.id}`}
                      className="rounded-btn bg-brand px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-brand-dark"
                    >
                      View
                    </Link>
                  </li>
                ))}
              </ul>
              {s.openRequests.count > d.requests.length && (
                <Link
                  href="/carrier/shipments?tab=action"
                  data-testid="home-offers-all"
                  className="block px-4 pb-3 text-[13.5px] font-semibold text-brand-dark hover:underline"
                >
                  See all {s.openRequests.count} offers
                </Link>
              )}
            </section>
          )}
          <StatGrid label="Your numbers">
            <Stat
              large
              icon="inbox"
              tint="teal"
              label="Quote requests open"
              value={String(s.openRequests.count)}
              note={
                s.openRequests.firstClosesAt ? `First closes ${timeIST(s.openRequests.firstClosesAt)}` : 'None waiting'
              }
              tone={s.openRequests.count ? 'warn' : 'muted'}
            />
            <Stat
              large
              icon="truck"
              tint="blue"
              label="Trucks free tomorrow"
              value={String(s.freeTomorrow.count)}
              note={`of ${s.freeTomorrow.of}, with valid documents`}
            />
            <Stat
              large
              icon="receipt"
              tint="green"
              label="Unbilled after POD"
              value={lakh(s.unbilled.amount)}
              note={`${s.unbilled.trips} ${s.unbilled.trips === 1 ? 'shipment' : 'shipments'}`}
              tone={s.unbilled.trips ? 'warn' : 'muted'}
            />
            <Stat
              large
              icon="percent"
              tint="purple"
              label="Average margin"
              value={s.margin.pct != null ? `${s.margin.pct}%` : '—'}
              note={`Floor ${s.margin.floorPct}%${s.margin.trips ? ` · ${s.margin.trips} shipments` : ''}`}
              tone={s.margin.pct != null && s.margin.pct >= s.margin.floorPct ? 'good' : 'warn'}
            />
          </StatGrid>

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section aria-labelledby="ok-title" className="min-w-0 rounded-card border border-line bg-white">
              <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                <h2 id="ok-title" className="text-[17px] font-semibold">
                  Needs your OK
                </h2>
                {d.approvalsCount > 0 && (
                  <Link
                    href="/carrier/approvals"
                    className="text-[13.5px] font-semibold text-brand-dark hover:underline"
                  >
                    See all ({d.approvalsCount})
                  </Link>
                )}
              </div>

              {d.approvals.length === 0 && (
                <p className="px-4 py-5 text-[13.5px] text-ink-muted">
                  <span className="font-semibold text-ink">All clear.</span> Invoices, driver advances and other
                  decisions appear here.
                </p>
              )}

              {[...groups.entries()].map(([kind, rows]) => {
                const look = KIND_LOOK[kind] ?? OTHER;
                return (
                  <DecisionGroup
                    key={kind}
                    id={`group-${kind}`}
                    icon={look.icon}
                    tint={look.tint}
                    title={look.group}
                    count={`${rows.length} pending`}
                  >
                    {rows.map((a) => (
                      <li key={a.id}>
                        <ApprovalCard a={a} onDecided={decided} />
                      </li>
                    ))}
                  </DecisionGroup>
                );
              })}

              {s.unpaid.trips > 0 && (
                <DecisionGroup
                  id="group-payments"
                  icon="bank"
                  tint="green"
                  title="Payments to collect"
                  count={`${s.unpaid.trips} ${s.unpaid.trips === 1 ? 'invoice' : 'invoices'}`}
                >
                  <li>
                    <DecisionShell
                      icon="bank"
                      tint="green"
                      kind="Invoices"
                      title={`${lakh(s.unpaid.amount)} waiting for payment from shippers`}
                      sub={`${s.onRoad} ${s.onRoad === 1 ? 'shipment' : 'shipments'} on the road`}
                      actions={
                        <Link href="/carrier/shipments?tab=delivered" className={outlineBtn}>
                          View invoices
                        </Link>
                      }
                    />
                  </li>
                </DecisionGroup>
              )}
            </section>

            <div className="flex min-w-0 flex-col gap-4">
              <AiInsightsPanel
                endpoint="/carrier/insights/feed"
                targetHref={CARRIER_TARGET_HREF}
                pageHref="/carrier/ai-insights"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
