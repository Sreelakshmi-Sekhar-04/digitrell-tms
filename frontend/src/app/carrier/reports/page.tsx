'use client';

import Link from 'next/link';
import { useState } from 'react';
import { download } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { useToast } from '@/components/ui/Toast';
import { DataTable, td } from '@/components/masters/Table';
import type { CarrierReport } from '@/types/carrier.reports.types';

/** Invoices are due 15 days after they are sent; slower payers are pointed out. */
const TERMS_DAYS = 15;

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const notKnown = <span className="text-ink-muted">Not known</span>;

function Kpi({ label, value, note, warn }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <Card className="p-4" data-testid="report-kpi" aria-label={label}>
      <div className="text-[13px] text-ink-muted">{label}</div>
      <div className="tabular mt-1.5 font-display text-[28px] font-bold leading-tight">{value}</div>
      <div className={`mt-1 text-xs ${warn ? 'text-tone-action' : 'text-ink-muted'}`}>{note}</div>
    </Card>
  );
}

function Figures({ r }: { r: CarrierReport }) {
  const { billed, margin, unbilled, overdue } = r.kpis;
  const marginNote = [
    `Floor ${margin.floorPct}%`,
    margin.unknown ? `${margin.unknown} left out, cost not known` : count(margin.trips, 'shipment'),
  ].join(' · ');
  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      <Kpi label="Freight billed" value={rupees(billed.amount)} note={count(billed.trips, 'shipment')} />
      <Kpi
        label="Average margin"
        value={margin.pct != null ? `${margin.pct}%` : 'Not known'}
        note={marginNote}
        warn={margin.pct != null && margin.pct < margin.floorPct}
      />
      <Kpi
        label="Unbilled after POD"
        value={rupees(unbilled.amount)}
        note={`Today · ${count(unbilled.trips, 'shipment')}${unbilled.late ? `, ${unbilled.late} over ${unbilled.lateAfterDays} days` : ''}`}
        warn={unbilled.late > 0}
      />
      <Kpi
        label="Overdue receivables"
        value={rupees(overdue.amount)}
        note={`Today · ${count(overdue.invoices, 'invoice')}, ${count(overdue.shippers, 'shipper')}`}
        warn={overdue.invoices > 0}
      />
    </div>
  );
}

function MarginByLane({ lanes }: { lanes: CarrierReport['lanes'] }) {
  const max = Math.max(1, ...lanes.map((l) => l.marginPct ?? 0));
  return (
    <ul className="flex flex-col gap-3 px-5 pb-5" aria-label="Margin by lane">
      {lanes.map((l) => (
        <li key={l.lane} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-sm">
          <span className="min-w-0 break-words">
            {l.lane}
            <span className="block text-xs text-ink-muted">
              {count(l.trips, 'shipment')}
              {l.unknown ? ` · ${l.unknown} left out, cost not known` : ''}
            </span>
          </span>
          <span
            className={`tabular text-right font-semibold ${l.marginPct != null && l.marginPct < 0 ? 'text-tone-danger' : ''}`}
          >
            {l.marginPct != null ? `${l.marginPct}%` : notKnown}
          </span>
          <span aria-hidden="true" className="col-span-2 h-2.5 rounded bg-[#EEF2F1]">
            <span
              className="block h-full rounded bg-brand"
              style={{ width: `${(Math.max(0, l.marginPct ?? 0) / max) * 100}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Scorecard({ r }: { r: CarrierReport }) {
  return (
    <DataTable
      label="Shipper scorecard"
      headers={['Shipper', 'Shipments', ...(r.moneyOnly ? [] : ['On time', 'POD days']), 'Payment']}
    >
      {r.shippers.map((s) => (
        <tr key={s.shipper}>
          <td className={`${td} font-semibold`}>{s.shipper}</td>
          <td className={`${td} tabular`}>{s.shipments}</td>
          {!r.moneyOnly && (
            <>
              <td className={`${td} tabular`}>{s.onTimePct != null ? `${s.onTimePct}%` : notKnown}</td>
              <td className={`${td} tabular`}>{s.avgPodDays ?? notKnown}</td>
            </>
          )}
          <td className={`${td} whitespace-nowrap`}>
            {s.paysInDays == null ? (
              notKnown
            ) : (
              <Chip tone={s.paysInDays > TERMS_DAYS ? 'action' : 'success'}>Pays in {s.paysInDays} days</Chip>
            )}
          </td>
        </tr>
      ))}
    </DataTable>
  );
}

export default function CarrierReportsPage() {
  const toast = useToast();
  const [period, setPeriod] = useState('month');
  const res = useApi<CarrierReport>(`/carrier/reports?period=${period}`);
  const [exporting, setExporting] = useState(false);
  // Never show one period's figures under another while the new ones load.
  const r = res.data?.period.key === period ? res.data : null;

  const exportCsv = async () => {
    setExporting(true);
    try {
      await download(`/carrier/reports/export.csv?period=${period}`, `carrier-report-${period}.csv`);
    } catch {
      toast({ tone: 'error', title: 'The export could not be prepared. Please try again.' });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Reports"
        subtitle={r ? `${r.period.label} · all lanes` : 'Billing, margin per lane and your shipper scorecard.'}
        actions={
          <>
            <label className="sr-only" htmlFor="period">
              Period
            </label>
            <select
              id="period"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="min-h-[44px] rounded-btn border border-line-strong bg-white px-3 text-sm"
            >
              <option value="month">This month</option>
              <option value="last-month">Last month</option>
              <option value="quarter">This quarter</option>
            </select>
            <Button variant="secondary" onClick={exportCsv} loading={exporting} disabled={!r}>
              Export (CSV)
            </Button>
            <Link
              href="/carrier/reports/activity"
              className="inline-flex min-h-[44px] items-center rounded-btn border border-line-strong bg-white px-[18px] text-sm font-semibold hover:bg-[#F1F5F4]"
            >
              Activity log
            </Link>
          </>
        }
      />
      {!r && !res.error && <Skeleton lines={4} />}
      {res.error && (
        <Card>
          <EmptyState
            title="Couldn't load reports"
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
      {r && (
        <>
          <Figures r={r} />
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            <Card className="min-w-0 overflow-hidden">
              <h2 className="px-5 pt-4 text-[17px] font-semibold">Margin by lane</h2>
              <p className="px-5 pb-3 text-[13px] text-ink-muted">
                Average per shipment won in the period: freight less the trip cost on your rate card.
              </p>
              {r.lanes.length ? <MarginByLane lanes={r.lanes} /> : <EmptyState title="No shipments won in this period" />}
            </Card>
            <Card className="min-w-0 overflow-hidden">
              <h2 className="px-5 pb-3 pt-4 text-[17px] font-semibold">Shipper scorecard</h2>
              {r.shippers.length ? <Scorecard r={r} /> : <EmptyState title="No shipper activity in this period" />}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
