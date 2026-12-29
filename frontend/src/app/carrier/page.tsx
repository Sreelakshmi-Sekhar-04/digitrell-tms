'use client';

import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { timeIST } from '@/utils/date.utils';
import type { CarrierHomeRes } from '@/types/carrier.types';
import { greeting, lakh } from '@/utils/carrier.utils';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { AiInsightsRail } from '@/components/dashboard/AiInsightsRail';
import { KpiGrid, KpiTile } from '@/components/dashboard/HomeKpis';
import { Glyph } from '@/components/dashboard/Glyph';
import { TripsToUpdate } from '@/components/carrier/TripsToUpdate';
import { useCanRun } from '@/hooks/useCanRun';
import { CarrierDecisions, CarrierExceptions, PaymentsToCollect } from '@/components/carrier/CarrierHomeCards';

/** Today as "Tue, 8 Dec" in India time. */
const todayLabel = () =>
  new Date().toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/**
 * Carrier Home, same layout as the shipper's: header row, then a left column (4 tiles, Needs your action, exceptions)
 * beside the AI insights rail. One call to GET /carrier/home.
 */
export default function CarrierHomePage() {
  const { user } = useAuth();
  const canRun = useCanRun();
  const res = useApi<CarrierHomeRes>('/carrier/home');
  const first = user?.name.split(/\s+/)[0] ?? '';
  const d = res.data;
  const s = d?.stats;
  const late = d ? d.activeStats.delayed + d.activeStats.atRisk : 0;

  const decided = () => {
    res.reload();
    window.dispatchEvent(new Event('dtms:approvals-changed'));
  };

  return (
    <div className="grid grid-cols-1 gap-x-4 gap-y-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div>
        <h1 className="text-xl font-[650]">
          {greeting()}, {first}
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Here is your trip and fleet overview for today.{' '}
          {d &&
            (d.actionsCount
              ? `${d.actionsCount} ${d.actionsCount === 1 ? 'action is' : 'actions are'} waiting for you.`
              : 'Nothing needs your action right now.')}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 xl:w-max xl:flex-nowrap xl:justify-end xl:self-end xl:justify-self-end">
        <span className="mr-1 text-sm text-ink-muted">{todayLabel()}</span>
        <LinkButton href="/carrier/shipments?tab=action">
          <Glyph name="inbox" />
          Open quote requests
        </LinkButton>
      </div>

      <div className="flex min-w-0 flex-col gap-4 self-start">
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
                href="/carrier/shipments?tab=action"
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
                href="/carrier/shipments?tab=transit"
                icon="truck"
                tint="blue"
                label="Active shipments"
                value={String(s.activeShipments.count)}
                note={`${s.activeShipments.onTime} on time`}
                tone="muted"
              />
              <KpiTile
                href="/carrier/shipments?tab=transit"
                icon="clock"
                tint="purple"
                label="Delayed / at risk"
                value={String(late)}
                note={`${d.activeStats.delayed} delayed, ${d.activeStats.atRisk} at risk`}
                tone={late ? 'warn' : 'muted'}
              />
              <KpiTile
                href="/carrier/shipments?tab=delivered"
                icon="receipt"
                tint="green"
                label="Invoice pending"
                value={lakh(s.unbilled.amount)}
                note={`${s.unbilled.trips} ${s.unbilled.trips === 1 ? 'shipment' : 'shipments'}`}
                tone={s.unbilled.trips ? 'warn' : 'muted'}
              />
            </KpiGrid>

            <CarrierDecisions items={d.actions} count={d.actionsCount} onDecided={decided} />

            {canRun && <TripsToUpdate onChanged={res.reload} />}

            <CarrierExceptions trips={d.activeTrips} total={late + d.activeStats.pickupMissed} />

            {s.unpaid.trips > 0 && <PaymentsToCollect amount={s.unpaid.amount} invoices={s.unpaid.trips} onRoad={s.onRoad} />}
          </>
        )}
      </div>

      <AiInsightsRail side="carrier" />
    </div>
  );
}
