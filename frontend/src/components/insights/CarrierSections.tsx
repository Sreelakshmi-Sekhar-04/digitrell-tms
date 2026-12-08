'use client';

import { rupees } from '@/utils/format.utils';
import type { CarrierIntelligence } from '@/types/intelligence.types';
import { Bars, DataTable, Delta, Empty, HBars, Kpi, Line, MiniStats, Panel, fmt } from './IntelligenceParts';
import { TripList } from './ShipperSections';

/** Carrier sections of the AI insights page. Every figure comes from GET /carrier/insights/intelligence. */

export function CarrierKpis({ d }: { d: CarrierIntelligence }) {
  const b = d.trends.buckets;
  const labels = b.map((x) => x.label);
  const inv = d.financial.invoices;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
      <Kpi
        label="Trips won"
        cmp={d.kpis.trips}
        sparkline={b.map((x) => x.trips)}
        sparkLabels={labels}
        hint="Trips awarded to you in the period (cancelled ones excluded), compared with the same length of time just before it."
      />
      <Kpi
        label="Trip completion"
        cmp={d.kpis.completionPct}
        f="pct"
        hint="Of trips that ended in the period, the share delivered rather than cancelled after award."
      />
      <Kpi
        label="Trip revenue (agreed)"
        cmp={d.kpis.revenue}
        f="rupees"
        sparkline={b.map((x) => x.revenue)}
        sparkLabels={labels}
        hint="Agreed amount of trips awarded to you in the period. Not the same as invoiced or paid."
      />
      <Kpi
        label="Fleet utilisation"
        cmp={d.kpis.utilisationPct}
        f="pct"
        sparkline={b.map((x) => x.utilisationPct)}
        sparkLabels={labels}
        hint="Truck-days spent on a trip (loading to delivery) divided by active trucks × days in the period."
      />
      <Kpi
        label="On-time delivery"
        cmp={d.operational.onTimePct}
        f="pct"
        sparkline={b.map((x) => x.onTimePct)}
        sparkLabels={labels}
        hint="Share of trips delivered in the period that arrived by the promised ETA."
      />
      <Kpi
        label="Outstanding invoices"
        value={inv.outstanding}
        f="rupees"
        better="down"
        note={
          <>
            {inv.outstandingCount} invoices
            {inv.overdueCount > 0 && (
              <span className="font-semibold text-tone-danger">
                {' '}
                · {rupees(inv.overdue)} overdue ({inv.overdueCount})
              </span>
            )}
          </>
        }
        hint="Invoices you have raised that are not fully paid yet, and how much of that is past its due date."
      />
    </div>
  );
}

export function CarrierOperational({ d }: { d: CarrierIntelligence }) {
  const o = d.operational;
  const fl = o.fleet;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
      <Panel
        title="On-time delivery"
        subtitle={`Last ${d.trends.buckets.length} ${d.granularity === 'week' ? 'weeks' : 'months'}`}
        action={<span className="tabular text-[13px] font-semibold">{fmt(o.onTimePct.current, 'pct')}</span>}
      >
        <Line
          caption="On-time delivery per period"
          data={d.trends.buckets.map((x) => ({ label: x.label, value: x.onTimePct }))}
        />
      </Panel>

      <Panel title="Trips on the road" subtitle={`${o.running} running · ${o.delayed} late · ${o.atRisk} at risk`}>
        <TripList trips={o.attentionTrips} base="/carrier/shipments" />
      </Panel>

      <Panel title="Fleet" subtitle={`${fl.trucks} active trucks`}>
        <HBars
          caption="Fleet status"
          max={Math.max(1, fl.trucks)}
          rows={[
            { label: 'On a trip now', value: fl.onTrip, right: String(fl.onTrip) },
            { label: 'Available now', value: fl.available, right: String(fl.available) },
            {
              label: 'Blocked by an expired document',
              value: fl.blockedByDocuments,
              right: String(fl.blockedByDocuments),
              note: fl.blockedByDocuments ? 'Cannot take a trip until renewed' : undefined,
            },
          ]}
        />
        <div className="mt-3">
          <MiniStats
            items={[
              {
                label: 'Utilisation',
                value: fmt(fl.utilisationPct.current, 'pct'),
                sub: <Delta cmp={fl.utilisationPct} f="pct" />,
              },
              {
                label: 'Trip completion',
                value: fmt(o.completionPct.current, 'pct'),
                sub: <Delta cmp={o.completionPct} f="pct" />,
              },
            ]}
          />
        </div>
      </Panel>

      <Panel title="Drivers and PODs">
        <MiniStats
          items={[
            { label: 'Active drivers', value: o.drivers.active, sub: `${o.drivers.onTrip} on a trip · ${o.drivers.available} free` },
            {
              label: 'Advances waiting',
              value: o.settlements.advancesWaiting,
              sub: 'for approval',
              tone: o.settlements.advancesWaiting ? 'action' : undefined,
            },
            {
              label: 'Delivered without POD',
              value: o.podsPending.count,
              sub: o.podsPending.oldestDays != null ? `oldest ${o.podsPending.oldestDays} days ago` : undefined,
              tone: o.podsPending.count ? 'action' : undefined,
            },
            { label: 'Offers expired unanswered', value: o.missedOffers, sub: 'this period' },
          ]}
        />
      </Panel>

      <Panel title={`Idle trucks (${fl.idleOverDays}+ days)`} subtitle={`${fl.idleCount} idle`}>
        {fl.idle.length ? (
          <DataTable
            caption="Idle trucks"
            head={['Truck', 'Type', 'Idle for']}
            right={[2]}
            rows={fl.idle.map((t) => [
              t.truck,
              t.truckType,
              t.idleDays == null ? 'No trips yet' : `${t.idleDays} days`,
            ])}
          />
        ) : (
          <Empty>Every truck has worked in the last {fl.idleOverDays} days.</Empty>
        )}
      </Panel>

      <Panel title="Documents and settlements" subtitle={`Truck documents due within ${o.documents.withinDays} days`}>
        {o.documents.truckAlerts.length ? (
          <DataTable
            caption="Truck documents expiring or expired"
            head={['Truck', 'Document', 'Status']}
            rows={o.documents.truckAlerts.map((a) => [
              a.truck,
              a.document,
              <span key="s" className={a.daysLeft < 0 ? 'font-semibold text-tone-danger' : 'text-tone-action'}>
                {a.daysLeft < 0
                  ? `Expired ${-a.daysLeft} days ago`
                  : a.daysLeft === 0
                    ? 'Expires today'
                    : `${a.daysLeft} days left`}
              </span>,
            ])}
          />
        ) : (
          <Empty>No truck document is due in the next {o.documents.withinDays} days.</Empty>
        )}
        <div className="mt-3">
          <MiniStats
            items={[
              {
                label: 'Licences due in 30 days',
                value: o.documents.licencesExpiring,
                tone: o.documents.licencesExpiring ? 'action' : undefined,
              },
              {
                label: 'Open driver settlements',
                value: o.settlements.open,
                sub: o.settlements.open > 0 ? `balance ${rupees(o.settlements.balance)}` : undefined,
              },
            ]}
          />
        </div>
      </Panel>
    </div>
  );
}

export function CarrierFinancial({ d }: { d: CarrierIntelligence }) {
  const f = d.financial;
  const e = f.recordedExpenses;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
      <Panel title="Revenue by lane" subtitle="Agreed revenue on trips won">
        {f.lanes.length ? (
          <HBars
            caption="Revenue by lane"
            rows={f.lanes.map((l) => ({
              label: l.lane,
              value: l.revenue,
              right: rupees(l.revenue),
              note: `${l.trips} trips`,
            }))}
          />
        ) : (
          <Empty>No trips won in this period.</Empty>
        )}
      </Panel>

      <Panel title="Revenue and money owed">
        <MiniStats
          items={[
            { label: 'Agreed revenue', value: fmt(f.revenue.current, 'rupees'), sub: <Delta cmp={f.revenue} f="rupees" /> },
            {
              label: 'Revenue per trip',
              value: fmt(f.revenuePerTrip.current, 'rupees'),
              sub: <Delta cmp={f.revenuePerTrip} f="rupees" />,
            },
            {
              label: 'Outstanding invoices',
              value: rupees(f.invoices.outstanding),
              sub: `${f.invoices.outstandingCount} invoices`,
            },
            {
              label: 'Overdue',
              value: rupees(f.invoices.overdue),
              sub: `${f.invoices.overdueCount} invoices past due date`,
              tone: f.invoices.overdueCount ? 'danger' : undefined,
            },
            {
              label: 'Driver advances paid',
              value: fmt(f.advancesPaid.current, 'rupees'),
              sub: <Delta cmp={f.advancesPaid} f="rupees" better="none" />,
            },
          ]}
        />
      </Panel>

      <Panel
        title="Revenue after trip expenses"
        subtitle="Only trips whose driver settlement is closed"
        className="lg:col-span-2 xl:col-span-1 2xl:col-span-2"
      >
        {e ? (
          <>
            <MiniStats
              items={[
                { label: 'Trips counted', value: e.trips },
                { label: 'Revenue', value: rupees(e.revenue) },
                { label: 'Expenses recorded by drivers', value: rupees(e.expenses) },
                { label: 'Revenue after expenses', value: rupees(e.afterExpenses) },
              ]}
            />
            <p className="mt-2 text-[12px] text-ink-muted">
              Truck costs such as EMI, salary and maintenance are not recorded in DigitRell, so this is not full profit.
            </p>
          </>
        ) : (
          <Empty>Shows once a trip in this period has a closed driver settlement with expenses.</Empty>
        )}
      </Panel>
    </div>
  );
}

export function CarrierTrends({ d }: { d: CarrierIntelligence }) {
  const b = d.trends.buckets;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
      <Panel title="Trips won">
        <Bars caption="Trips won per period" f="count" data={b.map((x) => ({ label: x.label, value: x.trips }))} />
      </Panel>
      <Panel title="Revenue" subtitle="Agreed amount of trips won">
        <Bars caption="Revenue per period" f="rupees" data={b.map((x) => ({ label: x.label, value: x.revenue }))} />
      </Panel>
      <Panel title="On-time delivery">
        <Line caption="On-time delivery per period" data={b.map((x) => ({ label: x.label, value: x.onTimePct }))} />
      </Panel>
      <Panel title="Fleet utilisation">
        <Line
          caption="Fleet utilisation per period"
          data={b.map((x) => ({ label: x.label, value: x.utilisationPct }))}
        />
      </Panel>
    </div>
  );
}
