'use client';

import Link from 'next/link';
import { rupees } from '@/utils/format.utils';
import { Chip } from '@/components/ui/Chip';
import type { AttentionTrip, ShipperIntelligence } from '@/types/intelligence.types';
import { Bars, DataTable, Delta, Empty, HBars, Kpi, Line, MiniStats, Panel, Split, fmt } from './IntelligenceParts';

/** Shipper sections of the AI insights page. Every figure comes from GET /insights/intelligence. */

export function ShipperKpis({ d }: { d: ShipperIntelligence }) {
  const a = d.kpis.attentionParts;
  const b = d.trends.buckets;
  const labels = b.map((x) => x.label);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
      <Kpi
        label="Shipments booked"
        cmp={d.kpis.shipments}
        better="none"
        sparkline={b.map((x) => x.shipments)}
        sparkLabels={labels}
        hint="Shipments created in the period, compared with the same length of time just before it."
      />
      <Kpi
        label="On-time delivery"
        cmp={d.kpis.onTimePct}
        f="pct"
        sparkline={b.map((x) => x.onTimePct)}
        sparkLabels={labels}
        hint="Share of shipments delivered in the period that arrived by the ETA promised at loading. Shipments without a promised ETA are not counted."
      />
      <Kpi
        label="Logistics spend"
        cmp={d.kpis.spend}
        f="rupees"
        better="none"
        sparkline={b.map((x) => x.spend)}
        sparkLabels={labels}
        hint="Agreed (awarded) freight of shipments awarded in the period. Detention and claims are not included. Shown without good or bad colour because spend moves with volume; see cost per shipment."
      />
      <Kpi
        label="Cost per shipment"
        cmp={d.financial.costPerShipment}
        f="rupees"
        better="down"
        hint="Agreed freight divided by the shipments awarded in the period."
      />
      <Kpi
        label="Shipments delivered"
        value={d.operational.delivered}
        better="none"
        sparkline={b.map((x) => x.delivered)}
        sparkLabels={labels}
        note="in this period"
        hint="Shipments delivered in the period."
      />
      <Kpi
        label="Open issues"
        hint="Right now: shipments late or at risk, approvals waiting, delivered shipments without an accepted POD, and rate cards ending within 30 days."
        value={d.kpis.attention}
        note={`${a.delayedOrAtRisk} late or at risk · ${a.approvals} approvals · ${a.podsPending} PODs · ${a.rateCardsExpiring} rate cards`}
      />
    </div>
  );
}

export function TripList({ trips, base }: { trips: AttentionTrip[]; base: string }) {
  if (!trips.length) return <Empty>No shipment is late or at risk right now.</Empty>;
  return (
    <ul className="-mx-3.5 flex flex-col">
      {trips.map((t) => (
        <li
          key={t.tripId}
          className="flex flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-line-faint px-3.5 py-1.5 first:border-0"
        >
          <Link
            href={`${base}/${t.tripId}`}
            className="inline-flex min-h-[44px] items-center text-[13px] font-semibold text-brand-dark hover:underline"
          >
            {t.shipment}
          </Link>
          <span className="min-w-0 flex-1 truncate text-[13px] text-ink-soft">
            {t.lane}
            {t.carrier ? ` · ${t.carrier}` : ''}
          </span>
          <Chip tone={t.health === 'delayed' ? 'danger' : 'action'}>
            {t.health === 'delayed' ? `Late ${t.hoursLate != null ? fmt(t.hoursLate, 'hours') : ''}` : 'At risk'}
          </Chip>
          <span className="w-full text-[12px] text-ink-muted">{t.reasons.join(' · ')}</span>
        </li>
      ))}
    </ul>
  );
}

export function ShipperOperational({ d }: { d: ShipperIntelligence }) {
  const o = d.operational;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
      <Panel
        title="On-time delivery"
        subtitle={`Last ${d.trends.buckets.length} ${d.granularity === 'week' ? 'weeks' : 'months'}`}
        action={<span className="tabular text-[13px] font-semibold">{fmt(o.deliveryOnTimePct.current, 'pct')}</span>}
      >
        <Line
          caption="On-time delivery per period"
          data={d.trends.buckets.map((x) => ({ label: x.label, value: x.onTimePct }))}
        />
      </Panel>

      <Panel title="Pickup and delivery performance" subtitle={`${o.delivered} delivered in this period`}>
        <MiniStats
          items={[
            {
              label: 'Delivered on time',
              value: fmt(o.deliveryOnTimePct.current, 'pct'),
              sub: <Delta cmp={o.deliveryOnTimePct} f="pct" />,
            },
            {
              label: 'Truck at plant on time',
              value: fmt(o.pickupOnTimePct.current, 'pct'),
              sub: `${o.pickupsMeasured} pickups measured`,
            },
            {
              label: 'Average transit',
              value: fmt(o.avgTransitHours.current, 'hours'),
              sub: <Delta cmp={o.avgTransitHours} f="hours" better="down" />,
            },
            {
              label: 'PODs waiting for review',
              value: o.podsPending.count,
              sub: o.podsPending.oldestDays != null ? `oldest delivered ${o.podsPending.oldestDays} days ago` : undefined,
              tone: o.podsPending.count ? 'action' : undefined,
            },
          ]}
        />
      </Panel>

      <Panel title="Shipments on the road" subtitle={`${o.active} active · ${o.delayed} late · ${o.atRisk} at risk`}>
        <TripList trips={o.attentionTrips} base="/shipments" />
      </Panel>

      <Panel title="Carrier on-time, now vs before" subtitle="Biggest drop first">
        {o.carrierChanges.length ? (
          <HBars
            caption="Carrier on-time delivery against the previous period"
            max={100}
            rows={o.carrierChanges.map((c) => {
              const ch = c.onTimePct != null && c.previousOnTimePct != null ? c.onTimePct - c.previousOnTimePct : null;
              return {
                label: c.carrier,
                value: c.onTimePct,
                right: `${fmt(c.onTimePct, 'pct')}${ch == null ? '' : ` (${ch > 0 ? '+' : ch < 0 ? '−' : ''}${Math.abs(ch)} pts)`}`,
                note: `${c.delivered} delivered · before ${fmt(c.previousOnTimePct, 'pct')}`,
              };
            })}
          />
        ) : (
          <Empty>No deliveries in this period yet.</Empty>
        )}
      </Panel>

      <Panel title="Delivery performance by lane" subtitle="On-time share, with transit time">
        {o.lanes.length ? (
          <HBars
            caption="Delivery performance by lane"
            max={100}
            rows={o.lanes.map((l) => ({
              label: l.lane,
              value: l.onTimePct,
              right: `${fmt(l.onTimePct, 'pct')} on time`,
              note: `${l.delivered} delivered · avg transit ${fmt(l.avgTransitHours, 'hours')}`,
            }))}
          />
        ) : (
          <Empty>No deliveries in this period yet.</Empty>
        )}
      </Panel>

      <Panel
        title="Carrier offer acceptance"
        subtitle="Offers and quote requests sent in this period. Pending offers are not counted in the rates."
        className="lg:col-span-2 xl:col-span-1 2xl:col-span-2"
      >
        {o.carrierAcceptance.length ? (
          <DataTable
            caption="Carrier offer acceptance"
            head={['Carrier', 'Offers', 'Accepted or quoted', 'Declined', 'Expired', 'Acceptance', 'Rejection']}
            right={[1, 2, 3, 4, 5, 6]}
            rows={o.carrierAcceptance.map((c) => [
              c.carrier,
              c.offers,
              c.accepted,
              c.declined,
              c.expired,
              <span
                key="a"
                className={c.acceptancePct != null && c.acceptancePct < 60 ? 'font-semibold text-tone-danger' : ''}
              >
                {fmt(c.acceptancePct, 'pct')}
              </span>,
              fmt(c.rejectionPct, 'pct'),
            ])}
          />
        ) : (
          <Empty>No offers were sent in this period.</Empty>
        )}
      </Panel>
    </div>
  );
}

export function ShipperFinancial({ d }: { d: ShipperIntelligence }) {
  const f = d.financial;
  const overBy = f.budget != null && f.budgetedSpend != null ? f.budgetedSpend - f.budget : null;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
      <Panel title="Spend vs budget by lane" subtitle="Tick marks the budget; red means over budget">
        {f.lanes.length ? (
          <HBars
            caption="Spend against budget by lane"
            rows={f.lanes.map((l) => ({
              label: l.lane,
              value: l.spend,
              limit: l.budget,
              right: l.budget == null ? rupees(l.spend) : `${rupees(l.spend)} / ${rupees(l.budget)}`,
              note: `${l.shipments} shipments${l.budget == null ? ' · no budget set' : ''}`,
            }))}
          />
        ) : (
          <Empty>Nothing awarded in this period.</Empty>
        )}
      </Panel>

      <Panel title="Spend at a glance">
        <MiniStats
          items={[
            { label: 'Freight awarded', value: fmt(f.spend.current, 'rupees'), sub: <Delta cmp={f.spend} f="rupees" better="none" /> },
            {
              label: 'Budget vs actual',
              value: f.budget == null ? '—' : `${rupees(f.budgetedSpend)} of ${rupees(f.budget)}`,
              sub:
                overBy == null
                  ? 'No shipment had a budget'
                  : overBy > 0
                    ? `${rupees(overBy)} over budget`
                    : `${rupees(-overBy)} under budget`,
              tone: overBy != null && overBy > 0 ? 'danger' : undefined,
            },
            {
              label: 'Cost per shipment',
              value: fmt(f.costPerShipment.current, 'rupees'),
              sub: <Delta cmp={f.costPerShipment} f="rupees" better="down" />,
            },
            {
              label: 'Cost per tonne',
              value: fmt(f.costPerTonne.current, 'rupees'),
              sub: f.tonnes ? `${f.tonnes} t with a weight` : 'No weights entered',
            },
          ]}
        />
        <h4 className="mb-1.5 mt-3 text-[12.5px] font-semibold">Contract vs spot</h4>
        <Split
          parts={[
            {
              label: 'Contract',
              value: f.contract.spend ?? 0,
              note: `${f.contract.shipments} shipments`,
              cls: 'bg-brand',
            },
            {
              label: 'Spot (quotes)',
              value: f.spot.spend ?? 0,
              note: `${f.spot.shipments} shipments`,
              cls: 'bg-[#94A3B8]',
            },
          ]}
        />
      </Panel>

      <Panel title="Spend by carrier" subtitle="Share of freight awarded">
        {f.carriers.length ? (
          <HBars
            caption="Spend by carrier"
            max={100}
            rows={f.carriers.map((c) => {
              const share = f.spend.current ? Math.round(((c.spend ?? 0) / f.spend.current) * 100) : 0;
              return {
                label: c.carrier,
                value: share,
                right: `${rupees(c.spend)} · ${share}%`,
                note: `${c.shipments} shipments`,
              };
            })}
          />
        ) : (
          <Empty>Nothing awarded in this period.</Empty>
        )}
      </Panel>

      <Panel title="Rate discrepancies" subtitle="Invoiced freight that differs from the agreed amount">
        {f.discrepancies.count ? (
          <DataTable
            caption="Invoices that differ from the agreed amount"
            head={['Shipment', 'Carrier', 'Agreed', 'Invoiced', 'Difference']}
            right={[2, 3, 4]}
            rows={f.discrepancies.rows.map((r) => [
              <Link key={r.tripId} href={`/shipments/${r.tripId}`} className="text-brand-dark hover:underline">
                {r.shipment}
              </Link>,
              r.carrier ?? '—',
              rupees(r.agreed),
              rupees(r.invoiced),
              <span key="d" className={r.difference! > 0 ? 'font-semibold text-tone-danger' : 'font-semibold'}>
                {r.difference! > 0 ? '+' : ''}
                {rupees(r.difference)}
              </span>,
            ])}
          />
        ) : (
          <Empty>Every invoice in this period matches the agreed amount.</Empty>
        )}
      </Panel>
    </div>
  );
}

export function ShipperTrends({ d }: { d: ShipperIntelligence }) {
  const b = d.trends.buckets;
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
      <Panel title="Shipment volume" subtitle="Shipments booked">
        <Bars
          caption="Shipments booked per period"
          f="count"
          data={b.map((x) => ({ label: x.label, value: x.shipments }))}
        />
      </Panel>
      <Panel title="On-time delivery">
        <Line caption="On-time delivery per period" data={b.map((x) => ({ label: x.label, value: x.onTimePct }))} />
      </Panel>
      <Panel title="Freight spend" subtitle="Freight awarded">
        <Bars
          caption="Freight awarded per period"
          f="rupees"
          data={b.map((x) => ({ label: x.label, value: x.spend }))}
        />
      </Panel>
      <Panel title="Carrier on-time trend" subtitle="Your 3 busiest carriers">
        {d.trends.carriers.length ? (
          <DataTable
            caption="On-time delivery per carrier and period"
            head={['Carrier', ...b.map((x) => x.label)]}
            right={b.map((_, i) => i + 1)}
            rows={d.trends.carriers.map((c) => [c.carrier, ...c.onTimePct.map((v) => fmt(v, 'pct'))])}
          />
        ) : (
          <Empty>No deliveries in these periods yet.</Empty>
        )}
      </Panel>
    </div>
  );
}
