'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState, type MouseEvent } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/lib/auth';
import { rupees, tonnes } from '@/utils/format.utils';
import { dateShort } from '@/utils/date.utils';
import { LOADS_URL_KEY, loadAction } from '@/utils/carrier.utils';
import type { LoadSummary, LoadsTabId } from '@/types/carrier.types';
import { LOADS_TABS } from '@/constants/carrier.constants';
import { Button, LinkButton } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { Tabs } from '@/components/ui/Tabs';
import { SearchInput, Toolbar } from '@/components/ui/Toolbar';
import { TripStepDialog } from '@/components/carrier/road/TripStepDialog';
import { DataTable, nowrap, num, td, useTableView } from '@/components/masters/Table';

/** Shipments: quote requests and won trips, needs-action first. Each row shows its own next action. */
function LoadsInner() {
  const { user } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (LOADS_TABS.find((t) => t.id === params.get('tab'))?.id ?? 'all') as LoadsTabId;
  const q = params.get('q') ?? '';
  const [search, setSearch] = useState(q);
  const [stepFor, setStepFor] = useState<string | null>(null);
  const list = useApi<{ loads: LoadSummary[]; counts: Record<LoadsTabId, number> }>(
    `/carrier/loads?group=${tab}&q=${encodeURIComponent(q)}`,
  );

  const url = (next: { tab?: LoadsTabId; q?: string }) => {
    const p = new URLSearchParams(params.toString());
    if (next.tab) p.set('tab', next.tab);
    if (next.q !== undefined) next.q ? p.set('q', next.q) : p.delete('q');
    const qs = p.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };
  const go = (next: { tab?: LoadsTabId; q?: string }) => router.replace(url(next), { scroll: false });
  useEffect(() => {
    window.sessionStorage.setItem(LOADS_URL_KEY, url({}));
  }, [params, pathname]); // url() reads only these

  // Search updates the URL after a short pause. Opening a load cancels a pending update, so the
  // delayed replace can't pull you back to the list; the typed search is still remembered for the way back.
  const searchTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    searchTimer.current = window.setTimeout(() => search !== q && go({ q: search }), 300);
    return () => window.clearTimeout(searchTimer.current);
  }, [search]);
  const leaving = () => {
    window.clearTimeout(searchTimer.current);
    window.sessionStorage.setItem(LOADS_URL_KEY, url({ q: search }));
  };
  const openRow = (e: MouseEvent, href: string) => {
    if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
    leaving();
    router.push(href);
  };

  const counts = list.data?.counts;
  const table = useTableView(list.data?.loads ?? [], {
    sorts: {
      number: (l) => l.number,
      lane: (l) => `${l.origin} ${l.destination}`,
      pickup: (l) => l.pickupDate,
      status: (l) => l.label,
      amount: (l) => l.amount,
    },
  });
  const rows = table.rows;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Shipments"
        subtitle="Quote requests from your shippers at their contract rate, and the shipments you won."
      />
      <Card>
        <Tabs
          label="Shipments"
          tabs={LOADS_TABS.map((t) => ({ ...t, count: counts?.[t.id] }))}
          value={tab}
          onChange={(id) => go({ tab: id })}
        />
        <Toolbar
          active={!!search}
          onClear={() => {
            setSearch('');
            go({ q: '' });
          }}
          count={<span data-testid="load-count">{rows.length} shown</span>}
          className="border-b border-line"
        >
          <SearchInput label="Search shipments" value={search} onChange={setSearch} placeholder="Search load, shipper or city" />
        </Toolbar>
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {list.loading && !list.data ? (
            <div className="p-4">
              <Skeleton />
            </div>
          ) : list.error ? (
            <EmptyState
              title="Couldn't load your shipments"
              action={
                <Button variant="secondary" onClick={list.reload}>
                  Try again
                </Button>
              }
            >
              {list.error}
            </EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState title={q ? 'No shipments match your search' : 'Nothing here'}>
              {q
                ? 'Try a shipment number, shipper or city.'
                : 'Quote requests from shippers you have a contract rate with appear here, and on WhatsApp.'}
            </EmptyState>
          ) : (
            <DataTable
              label="Shipments"
              cards="compact"
              sort={table.sort}
              dir={table.dir}
              onSort={table.onSort}
              headers={[
                { label: 'Shipment', sort: 'number' },
                { label: 'Lane', sort: 'lane' },
                'Truck and cargo',
                { label: 'Pickup', sort: 'pickup' },
                { label: 'Status', sort: 'status' },
                'Next step',
                { label: 'Amount', sort: 'amount', align: 'right' },
                { label: 'Action', srOnly: true },
              ]}
            >
              {rows.map((l) => {
                const href = `/carrier/shipments/${l.id}`;
                const action = loadAction(l, user);
                return (
                  <tr key={l.id} data-testid="load-row" onClick={(e) => openRow(e, href)} className="cursor-pointer">
                    <td data-slot="title" className={td}>
                      <Link href={href} onClick={leaving} className={`${nowrap} font-semibold text-brand-dark underline-offset-2 hover:underline`}>
                        {l.number}
                      </Link>
                      <span className="block text-xs text-ink-muted md:max-w-[9rem] md:truncate xl:max-w-[13rem]" title={l.shipper}>
                        {l.shipper}
                      </span>
                    </td>
                    <td data-slot="main" className={`${td} font-semibold`}>
                      <span className="block md:max-w-[10rem] md:truncate xl:max-w-[15rem]" title={`${l.origin} → ${l.destination}`}>
                        {l.origin} → {l.destination}
                      </span>
                    </td>
                    <td data-slot="fact" className={td}>
                      <span className="whitespace-nowrap max-md:hidden">{l.truckType}</span>
                      <span
                        className="block text-xs text-ink-muted md:max-w-[9rem] md:truncate xl:max-w-[14rem]"
                        title={`${tonnes(l.weightTonnes)} · ${l.material}${l.oversized ? ' · Oversized' : ''}`}
                      >
                        <span className="md:hidden">{l.truckType} · </span>
                        {l.oversized && <span className="font-semibold text-tone-action">Oversized · </span>}
                        {tonnes(l.weightTonnes)} · {l.material}
                      </span>
                    </td>
                    <td data-slot="fact" className={`${td} ${nowrap}`} data-label="Pickup">
                      {dateShort(l.pickupDate)}
                    </td>
                    <td data-slot="status" className={td}>
                      <Chip tone={l.tone}>{l.label}</Chip>
                    </td>
                    <td data-slot="note" className={`${td} font-medium`}>{l.nextStep}</td>
                    <td data-slot="fact" className={`${td} ${num} font-semibold`} data-label="Amount">
                      {l.amount != null ? rupees(l.amount) : '—'}
                    </td>
                    <td data-slot="actions" className={`${td} ${nowrap} md:text-right`}>
                      {action && (l.panel === 'ready' || l.panel === 'transit') ? (
                        // The next step is recorded here, without leaving the list.
                        <Button size="sm" variant="secondary" onClick={() => setStepFor(l.id)}>
                          {action}
                        </Button>
                      ) : (
                        action && (
                          <LinkButton size="sm" variant="secondary" href={href} onClick={leaving}>
                            {action}
                          </LinkButton>
                        )
                      )}
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          )}
        </div>
      </Card>
      {stepFor && <TripStepDialog loadId={stepFor} onClose={() => setStepFor(null)} onChanged={list.reload} />}
    </div>
  );
}

export default function CarrierLoadsPage() {
  return (
    <Suspense fallback={null}>
      <LoadsInner />
    </Suspense>
  );
}
