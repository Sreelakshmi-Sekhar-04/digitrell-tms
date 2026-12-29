'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { download } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { dateTimeIST } from '@/utils/date.utils';
import { FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import { CONTROL_HEIGHT, inputClass } from '@/components/ui/Field';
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
}


export default function ActivityPage() {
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
  const res = useApi<Res>(`/activity?${query}`);
  const pages = res.data ? Math.max(1, Math.ceil(res.data.total / res.data.pageSize)) : 1;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Activity log"
        back={{ href: '/reports', label: 'Reports' }}
        subtitle="Every agent action and human decision, with who, when and why. Read-only: entries can't be edited or deleted."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              download(
                `/activity/export.csv?${new URLSearchParams({ q: debounced, who, type, days })}`,
                'activity-log.csv',
              ).catch(() => toast({ tone: 'error', title: 'The export could not be prepared.' }))
            }
          >
            Export CSV
          </Button>
        }
      />
      <Card>
        <Toolbar
          className="border-b border-line"
          count={res.data ? `${res.data.total} entr${res.data.total === 1 ? 'y' : 'ies'}` : undefined}
        >
          <input
            aria-label="Shipment number"
            placeholder="Shipment no., e.g. SH-24131"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className={`${inputClass()} ${CONTROL_HEIGHT} sm:!w-60`}
          />
          <FilterSelect
            label="Who"
            value={who}
            defaultValue="all"
            onChange={setWho}
            options={[
              { value: 'all', label: 'Everyone' },
              { value: 'people', label: 'People only' },
              { value: 'agents', label: 'Agents and carriers' },
            ]}
          />
          <FilterSelect
            label="Action type"
            value={type}
            defaultValue="all"
            onChange={setType}
            options={[
              { value: 'all', label: 'All actions' },
              { value: 'decisions', label: 'Approvals and decisions' },
              { value: 'money', label: 'Money' },
              { value: 'changes', label: 'Cancellations and edits' },
              { value: 'settings', label: 'Settings and users' },
            ]}
          />
          <FilterSelect
            label="Period"
            value={days}
            defaultValue="7"
            onChange={setDays}
            options={[
              { value: '1', label: 'Today' },
              { value: '7', label: 'Last 7 days' },
              { value: '30', label: 'Last 30 days' },
            ]}
          />
        </Toolbar>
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
            <DataTable label="Activity" cards headers={['Time', 'Who', 'What', 'Record', 'Reason']}>
              {res.data.entries.map((e) => (
                <tr key={e.id}>
                  <td data-label="Time" className={`${td} whitespace-nowrap`}>{dateTimeIST(e.at)}</td>
                  <td data-label="Who" className={`${td} md:whitespace-nowrap`}>
                    {e.isPerson ? (
                      e.who
                    ) : (
                      <span className="rounded-md bg-line-faint px-2 py-0.5 text-xs font-semibold text-ink-soft">
                        {e.who}
                      </span>
                    )}
                  </td>
                  <td data-label="What" className={td}>{e.text}</td>
                  <td data-label="Record" className={`${td} whitespace-nowrap`}>
                    {e.record && e.tripId ? (
                      <Link href={`/shipments/${e.tripId}`} className="font-semibold hover:underline">
                        {e.record}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td data-label="Reason" className={`${td} text-ink-muted`}>{e.reason}</td>
                </tr>
              ))}
            </DataTable>
            <div className="flex items-center justify-between px-3 py-2 text-xs text-ink-muted [&:has(button)]:border-t [&:has(button)]:border-line">
              <span>{pages > 1 ? `Page ${page} of ${pages}` : ''}</span>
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
