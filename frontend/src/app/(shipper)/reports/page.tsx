'use client';

import Link from 'next/link';
import { useState } from 'react';
import { download } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { FilterSelect } from '@/components/ui/Toolbar';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { DataTable, num, td } from '@/components/masters/Table';
import type { CarrierScorecard, InsightReport } from '@/types/report.types';

function ScorecardCard() {
  const sc = useApi<CarrierScorecard>('/insights/scorecard');
  return (
    <Card className="overflow-hidden">
      <h2 className="px-4 pt-3 text-lg font-semibold">Carrier scorecard, last 90 days</h2>
      <p className="px-4 pb-3 text-sm text-ink-muted">
        Worked out from your shipments. Nobody can edit it. On time = delivered by the ETA given at loading; freight vs
        contract = awarded amount against the rate card.
      </p>
      {sc.loading && !sc.data ? (
        <div className="p-5">
          <Skeleton />
        </div>
      ) : sc.error ? (
        <EmptyState
          title="Couldn't load the scorecard"
          action={
            <Button variant="secondary" onClick={sc.reload}>
              Try again
            </Button>
          }
        >
          {sc.error}
        </EmptyState>
      ) : sc.data && sc.data.carriers.length ? (
        <DataTable
          label="Carrier scorecard, last 90 days"
          headers={[
            'Carrier',
            { label: 'Shipments placed', align: 'right' },
            { label: 'Offers passed / expired', align: 'right' },
            { label: 'On time', align: 'right' },
            { label: 'Avg POD time', align: 'right' },
            { label: 'Claims', align: 'right' },
            { label: 'Freight vs contract', align: 'right' },
          ]}
        >
          {sc.data.carriers.map((c) => (
            <tr key={c.carrierId}>
              <td className={`${td} font-semibold`}>{c.carrier}</td>
              <td className={`${td} ${num}`}>{c.tripsPlaced}</td>
              <td className={`${td} ${num}`}>
                {c.offersPassed} / {c.offersExpired}
              </td>
              <td className={`${td} ${num}`}>{c.onTimePct != null ? `${c.onTimePct}%` : '—'}</td>
              <td className={`${td} ${num}`}>{c.avgPodDays != null ? `${c.avgPodDays} days` : '—'}</td>
              <td className={`${td} ${num}`}>{c.claims ? `${c.claims} · ${rupees(c.claimValue)}` : '0'}</td>
              <td
                className={`${td} ${num} ${c.avgFreightVsContractPct != null && c.avgFreightVsContractPct > 0 ? 'text-tone-danger' : ''}`}
              >
                {c.avgFreightVsContractPct == null
                  ? '—'
                  : c.avgFreightVsContractPct > 0
                    ? `+${c.avgFreightVsContractPct}%`
                    : `${c.avgFreightVsContractPct}%`}
              </td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <EmptyState title="No carrier activity in the last 90 days" />
      )}
    </Card>
  );
}

function Kpi({ label, value, note, warn }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <div className="bg-surface px-4 py-3">
      <div className="text-xs font-medium text-ink-muted">{label}</div>
      <div className="tabular mt-0.5 text-2xl font-[650]">{value}</div>
      <div className={`text-xs ${warn ? 'text-tone-action' : 'text-ink-muted'}`}>{note}</div>
    </div>
  );
}

/**
 * Spend by lane: one series (spend) as sorted horizontal bars in the brand colour, the lane budget
 * as a thin dark tick on the same scale. Values sit in the table columns, so the chart and its
 * table view are one thing; each bar also has a hover/focus tooltip via its title.
 */
function SpendByLane({ rows }: { rows: InsightReport['byLane'] }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.spend, r.budget)));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm" aria-label="Freight awarded by lane">
        <thead>
          <tr>
            {['Lane', 'Shipments', 'Awarded vs budget', 'Awarded', 'Budget'].map((h, i) => (
              <th
                key={h}
                scope="col"
                className={`whitespace-nowrap border-b border-line bg-subtle px-3 py-2 text-xs font-medium text-ink-muted ${i >= 3 ? 'text-right' : 'text-left'}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const over = r.budget > 0 && r.spend > r.budget;
            return (
              <tr key={r.lane}>
                <td className={`${td} whitespace-nowrap font-semibold`}>{r.lane}</td>
                <td className={`${td} tabular`}>{r.trips}</td>
                <td className={`${td} w-[45%] min-w-[180px]`}>
                  <div
                    role="img"
                    className="relative h-4"
                    title={`${r.lane}: ${rupees(r.spend)} awarded${r.budget ? ` of ${rupees(r.budget)} budget` : ''}`}
                    tabIndex={0}
                    aria-label={`${r.lane}: ${rupees(r.spend)} awarded${r.budget ? ` of ${rupees(r.budget)} budget` : ''}`}
                  >
                    <div
                      className="absolute inset-y-0 left-0 rounded-r-[4px] bg-brand"
                      style={{ width: `${(r.spend / max) * 100}%` }}
                    />
                    {r.budget > 0 && (
                      <div
                        aria-hidden="true"
                        className="absolute -inset-y-1 w-0.5 bg-ink"
                        style={{ left: `calc(${(r.budget / max) * 100}% - 1px)` }}
                      />
                    )}
                  </div>
                </td>
                <td
                  className={`${td} tabular whitespace-nowrap text-right font-semibold ${over ? 'text-tone-danger' : ''}`}
                >
                  {rupees(r.spend)}
                </td>
                <td className={`${td} tabular whitespace-nowrap text-right text-ink-muted`}>
                  {r.budget ? rupees(r.budget) : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 flex flex-wrap items-center gap-4 px-3.5 text-xs text-ink-muted">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-3 w-5 rounded-r-[3px] bg-brand" /> Awarded
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-4 w-0.5 bg-ink" /> Budget
        </span>
      </p>
    </div>
  );
}

export default function ReportsPage() {
  const toast = useToast();
  const [period, setPeriod] = useState('month');
  const res = useApi<InsightReport>(`/insights/reports?period=${period}`);
  const [exporting, setExporting] = useState(false);
  const r = res.data;

  const exportCsv = async () => {
    setExporting(true);
    try {
      await download(`/insights/reports/trips.csv?period=${period}`, `shipments-${period}.csv`);
    } catch {
      toast({ tone: 'error', title: 'The export could not be prepared. Please try again.' });
    } finally {
      setExporting(false);
    }
  };

  const k = r?.kpis;
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Reports"
        subtitle={
          r
            ? `${r.period.label} · all lanes`
            : 'Spend against budget, on-time delivery, POD speed and carrier scorecards.'
        }
        actions={
          <>
            <FilterSelect
              label="Period"
              value={period}
              defaultValue="month"
              onChange={setPeriod}
              options={[
                { value: 'month', label: 'This month' },
                { value: 'last-month', label: 'Last month' },
                { value: '90d', label: 'Last 90 days' },
              ]}
            />
            <Button variant="secondary" onClick={exportCsv} loading={exporting}>
              Export shipments (CSV)
            </Button>
            <LinkButton href="/reports/activity" variant="secondary">
              Activity log
            </LinkButton>
          </>
        }
      />
      {res.loading && !r && <Skeleton lines={4} />}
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
      {k && r && (
        <>
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-card border border-line bg-line shadow-card sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label="Freight awarded"
              value={rupees(k.spend)}
              note={
                k.budget
                  ? `${Math.round((k.spend / k.budget) * 100)}% of ${rupees(k.budget)} budget`
                  : 'No budgets set on shipments'
              }
              warn={!!k.budget && k.spend > k.budget}
            />
            <Kpi
              label="On-time delivery"
              value={k.onTimePct != null ? `${k.onTimePct}%` : '—'}
              note={
                k.onTimePct != null ? `of ${k.delivered} delivered, against the ETA at loading` : 'No deliveries yet'
              }
            />
            <Kpi
              label="Average POD time"
              value={k.avgPodDays != null ? `${k.avgPodDays} days` : '—'}
              note="Delivery to accepted POD"
            />
            <Kpi
              label="Shipments"
              value={String(k.trips)}
              note={`${k.awarded} awarded · ${k.claims} claim${k.claims === 1 ? '' : 's'}${k.claimValue ? ` (${rupees(k.claimValue)})` : ''}`}
            />
          </div>
          <div className="grid grid-cols-1 items-start gap-4">
            <Card className="overflow-hidden">
              <h2 className="px-4 pb-0.5 pt-3 text-lg font-semibold">Freight awarded by lane</h2>
              <p className="px-4 pb-3 text-sm text-ink-muted">
                Awarded amounts in the period, against the budgets set when booking.
              </p>
              {r.byLane.length ? <SpendByLane rows={r.byLane} /> : <EmptyState title="No awards in this period" />}
            </Card>
            <Card className="overflow-hidden">
              <h2 className="px-4 pb-2 pt-3 text-lg font-semibold">Carrier scorecard</h2>
              {r.scorecard.length ? (
                <DataTable
                  label="Carrier scorecard"
                  headers={[
                    'Carrier',
                    { label: 'Shipments', align: 'right' },
                    { label: 'On time', align: 'right' },
                    { label: 'POD days', align: 'right' },
                    { label: 'vs budget', align: 'right' },
                  ]}
                >
                  {r.scorecard.map((c) => (
                    <tr key={c.carrier}>
                      <td className={`${td} font-semibold`}>{c.carrier}</td>
                      <td className={`${td} ${num}`}>{c.trips}</td>
                      <td className={`${td} ${num}`}>{c.onTimePct != null ? `${c.onTimePct}%` : '—'}</td>
                      <td className={`${td} ${num}`}>{c.avgPodDays ?? '—'}</td>
                      <td
                        className={`${td} ${num} ${c.vsBudgetPct != null && c.vsBudgetPct > 0 ? 'text-tone-danger' : ''}`}
                      >
                        {c.vsBudgetPct == null ? '—' : c.vsBudgetPct > 0 ? `+${c.vsBudgetPct}%` : `${c.vsBudgetPct}%`}
                      </td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
                <EmptyState title="No carriers used in this period" />
              )}
            </Card>
            <ScorecardCard />
          </div>
        </>
      )}
    </div>
  );
}
