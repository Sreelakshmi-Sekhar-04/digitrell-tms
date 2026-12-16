'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { timeIST } from '@/utils/date.utils';
import type { CarrierHomeRes } from '@/types/carrier.types';
import { greeting, lakh } from '@/utils/carrier.utils';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { AiInsightsRail } from '@/components/dashboard/AiInsightsRail';
import { KpiGrid, KpiTile } from '@/components/dashboard/HomeKpis';
import { Glyph } from '@/components/dashboard/Glyph';
import { CarrierDecisions, CarrierExceptions, PaymentsToCollect } from '@/components/carrier/CarrierHomeCards';

/** Today as "Tue, 8 Dec" in India time. */
const todayLabel = () =>
  new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/**
 * Carrier Home, same layout as the shipper's: header row, then a left column (4 tiles, Needs your OK, exceptions)
 * beside the AI insights rail. One call to GET /carrier/home.
 */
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

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-4 xl:grid-cols-[minmax(0,1fr)_360px]">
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
      <div className="flex flex-wrap items-center gap-2.5 xl:w-max xl:flex-nowrap xl:justify-end xl:self-end xl:justify-self-end">
        <span className="mr-1 text-sm text-ink-muted">{todayLabel()}</span>
        <Link
          href="/carrier/shipments?tab=action"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-btn bg-brand px-[18px] text-sm font-semibold text-white hover:bg-brand-dark"
        >
          <Glyph name="inbox" />
          Open quote requests
        </Link>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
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
            <KpiGrid>
              <KpiTile
                href="/carrier/shipments"
                icon="inbox"
                tint="teal"
                label="Quote requests open"
                value={String(s.openRequests.count)}
                note={
                  s.openRequests.firstClosesAt ? `First closes ${timeIST(s.openRequests.firstClosesAt)}` : 'None waiting'
                }
                tone={s.openRequests.count ? 'warn' : 'muted'}
              />
              <KpiTile
                href="/carrier/fleet"
                icon="truck"
                tint="blue"
                label="Trucks free tomorrow"
                value={String(s.freeTomorrow.count)}
                note={`of ${s.freeTomorrow.of}, with valid documents`}
                tone="muted"
              />
              <KpiTile
                href="/carrier/shipments"
                icon="receipt"
                tint="green"
                label="Unbilled after POD"
                value={lakh(s.unbilled.amount)}
                note={`${s.unbilled.trips} ${s.unbilled.trips === 1 ? 'shipment' : 'shipments'}`}
                tone={s.unbilled.trips ? 'warn' : 'muted'}
              />
              <KpiTile
                href="/carrier/reports"
                icon="percent"
                tint="purple"
                label="Average margin"
                value={s.margin.pct != null ? `${s.margin.pct}%` : '—'}
                note={`Floor ${s.margin.floorPct}%${s.margin.trips ? ` · ${s.margin.trips} shipments` : ''}`}
                tone={s.margin.pct != null && s.margin.pct >= s.margin.floorPct ? 'good' : 'warn'}
              />
            </KpiGrid>

            <CarrierDecisions items={d.approvals} count={d.approvalsCount} onDecided={decided} />

            <CarrierExceptions trips={d.activeTrips} total={d.activeStats.delayed + d.activeStats.atRisk} />

            {s.unpaid.trips > 0 && <PaymentsToCollect amount={s.unpaid.amount} invoices={s.unpaid.trips} onRoad={s.onRoad} />}
          </>
        )}
      </div>

      <AiInsightsRail side="carrier" />
    </div>
  );
}
