'use client';

import Link from 'next/link';
import { FilterSelect } from '@/components/ui/Toolbar';
import { useEffect, useState } from 'react';
import { download } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { dateTimeIST } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { DataTable, td } from '@/components/masters/Table';

interface Entry {
  id: string;
  at: string;
  who: string;
  isPerson: boolean;
  action: string;
  text: string;
  record: string | null;
  tripId: string | null;
  reason: string | null;
}
interface Res {
  entries: Entry[];
  page: number;
  pageSize: number;
  total: number;
  /** Set when the log was too long to read in full. */
  note: string | null;
}

const sel = 'min-h-[36px] touch:min-h-[44px] rounded-btn border border-line-strong bg-surface px-3 text-sm';

export default function CarrierActivityPage() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [who, setWho] = useState('all');
  const [type, setType] = useState('all');
  const [days, setDays] = useState('7');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(q.trim()), 300);
    return () => window.clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [debounced, who, type, days]);
  const query = new URLSearchParams({ q: debounced, who, type, days, page: String(page) }).toString();
  const res = useApi<Res>(`/carrier/activity?${query}`);
  const pages = res.data ? Math.max(1, Math.ceil(res.data.total / res.data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/carrier/reports" className="font-semibold text-brand-dark hover:underline">
          ← Reports
        </Link>
      </nav>
      <PageHeader
        title="Activity log"
        subtitle="What your team did, and what happened on your shipments. Read-only: entries can't be edited or deleted."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              download(
                `/carrier/activity/export.csv?${new URLSearchParams({ q: debounced, who, type, days })}`,
                'activity-log.csv',
              ).catch(() => toast({ tone: 'error', title: 'The export could not be prepared.' }))
            }
          >
            Export CSV
          </Button>
        }
      />
      <Card className="overflow-hidden">
        <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
          <input
            aria-label="Shipment number"
            placeholder="Shipment no., e.g. SH-24131"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className={`${sel} w-56`}
          />
          <FilterSelect label="Who" value={who} onChange={setWho} defaultValue="all" options={[
              { value: 'all', label: 'Everyone' },
              { value: 'team', label: 'Your team' },
              { value: 'others', label: 'Shipper side and system' },
            ]} />
          <FilterSelect label="Action type" value={type} onChange={setType} defaultValue="all" options={[
              { value: 'all', label: 'All actions' },
              { value: 'shipments', label: 'Shipments' },
              { value: 'money', label: 'Money' },
              { value: 'fleet', label: 'Trucks and drivers' },
              { value: 'settings', label: 'Settings and users' },
            ]} />
          <FilterSelect label="Period" value={days} onChange={setDays} defaultValue="7" options={[
              { value: '1', label: 'Today' },
              { value: '7', label: 'Last 7 days' },
              { value: '30', label: 'Last 30 days' },
              { value: '90', label: 'Last 90 days' },
            ]} />
        </div>
        {res.data?.note && (
          <p role="status" className="border-b border-line px-4 py-2 text-sm text-tone-action">
            {res.data.note}
          </p>
        )}
        {res.loading && !res.data ? (
          <div className="p-5">
            <Skeleton />
          </div>
        ) : res.error ? (
          <EmptyState
            title="Couldn't load the log"
            action={
              <Button variant="secondary" onClick={res.reload}>
                Try again
              </Button>
            }
          >
            {res.error}
          </EmptyState>
        ) : !res.data?.entries.length ? (
          <EmptyState title="Nothing in this view">Try a longer period or clear the filters.</EmptyState>
        ) : (
          <>
            <DataTable label="Activity" headers={['Time', 'Who', 'What', 'Record', 'Reason']}>
              {res.data.entries.map((e) => (
                <tr key={e.id}>
                  <td className={`${td} whitespace-nowrap`}>{dateTimeIST(e.at)}</td>
                  <td className={td}>
                    {e.isPerson ? (
                      e.who
                    ) : (
                      <span className="rounded-md bg-line-faint px-2 py-0.5 text-xs font-semibold text-ink-soft">
                        {e.who}
                      </span>
                    )}
                  </td>
                  <td className={td}>{e.text}</td>
                  <td className={`${td} whitespace-nowrap`}>
                    {e.record && e.tripId ? (
                      <Link href={`/carrier/shipments/${e.tripId}`} className="font-semibold hover:underline">
                        {e.record}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={`${td} text-ink-muted`}>{e.reason ?? ''}</td>
                </tr>
              ))}
            </DataTable>
            <div className="flex items-center justify-between px-4 py-3 text-sm text-ink-muted">
              <span>
                {res.data.total} entr{res.data.total === 1 ? 'y' : 'ies'}
                {pages > 1 ? ` · page ${page} of ${pages}` : ''}
              </span>
              {pages > 1 && (
                <div className="flex gap-1.5">
                  <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    Previous
                  </Button>
                  <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                    Next
                  </Button>
                </div>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
