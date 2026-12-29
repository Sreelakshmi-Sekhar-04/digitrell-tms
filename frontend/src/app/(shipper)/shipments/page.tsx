'use client';

import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useApi } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { tonnes } from '@/utils/format.utils';
import { dateShort, timeIST } from '@/utils/date.utils';
import type { TripSummary } from '@/types/trip.types';
import { Button, LinkButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Menu } from '@/components/ui/Menu';
import { Pagination } from '@/components/ui/Pagination';
import { FilterSelect, Toolbar } from '@/components/ui/Toolbar';
import { CONTROL_HEIGHT, inputClass } from '@/components/ui/Field';
import { shipperAction } from '@/components/trips/listAction';
import { rememberShipmentsList } from '@/utils/list-return.utils';
import { TripStatusChip } from '@/components/ui/Chip';
import { riskText } from '@/utils/trip.utils';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { Tabs } from '@/components/ui/Tabs';
import { DataTable, nowrap, num, td } from '@/components/masters/Table';
import { materialLines } from '@/utils/booking.utils';
import type { Lane } from '@/types/master.types';
import { TRIP_TABS } from '@/constants/trip.constants';
import type { TripListRes, TripTab } from '@/types/trip.types';

const SORTS = ['booked', 'pickup', 'status', 'amount'] as const;

const VIEW_LABEL: Record<string, string> = {
  in_transit: 'In transit',
  arriving_today: 'Arriving today',
  delayed: 'Delayed',
  at_risk: 'At risk',
  late: 'Delayed or at risk',
  exceptions: 'Shipment exceptions',
  pods_pending: 'PODs to review',
  to_award: 'Quotes to award',
};

function TripsInner() {
  const { truckLabel } = useVehicleTypes();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (TRIP_TABS.find((t) => t.id === params.get('tab'))?.id ?? 'all') as TripTab;
  const view = params.get('view') ?? '';
  const q = params.get('q') ?? '';
  const laneId = params.get('laneId') ?? '';
  // A Home view (from a Home tile) lists by its own rule, so the "last N days" window is off.
  const days = params.get('days') ?? (view ? 'all' : '30');
  const page = Number(params.get('page') ?? 1);
  const [search, setSearch] = useState(q);
  const searchTimer = useRef<number | undefined>(undefined);
  // Keep the box in step when the URL's search changes from outside (e.g. the header search), but
  // never overwrite what is being typed: our own updates are recorded in `sentQ` and ignored here.
  const sentQ = useRef(q);
  useEffect(() => {
    if (q !== sentQ.current) {
      sentQ.current = q;
      setSearch(q);
    }
  }, [q]);
  // The filters we last asked for. router.replace is asynchronous, so quick successive changes build
  // on this instead of on a URL that may not have updated yet.
  const wanted = useRef(params.toString());
  useEffect(() => {
    wanted.current = params.toString();
  }, [params]);

  const setParams = (next: Record<string, string>) => {
    const p = new URLSearchParams(wanted.current);
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    if (!('page' in next)) p.delete('page');
    wanted.current = p.toString();
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };

  // Search as you type, after a short pause. Typing schedules it; Clear filters cancels it, so a
  // late update can't bring back filters that were just cleared.
  const onSearch = (value: string) => {
    setSearch(value);
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => {
      sentQ.current = value.trim();
      setParams({ q: value.trim() });
    }, 300);
  };
  const clearFilters = () => {
    window.clearTimeout(searchTimer.current);
    sentQ.current = '';
    setSearch('');
    // The sort is not a filter: it stays.
    const keep = new URLSearchParams();
    for (const k of ['sort', 'dir']) if (params.get(k)) keep.set(k, params.get(k)!);
    wanted.current = keep.toString();
    router.replace(keep.size ? `${pathname}?${keep}` : pathname);
  };
  useEffect(() => () => window.clearTimeout(searchTimer.current), []);

  const sort = SORTS.find((x) => x === params.get('sort'));
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc';
  const onSort = (key: string) =>
    setParams({ sort: key, dir: key === sort ? (dir === 'asc' ? 'desc' : 'asc') : key === 'booked' || key === 'amount' ? 'desc' : 'asc' });

  // The record's "Shipments" breadcrumb returns here with the same tab, filters, sort and page.
  useEffect(() => {
    const q = params.toString();
    rememberShipmentsList(q ? `${pathname}?${q}` : pathname);
  }, [params, pathname]);

  const query = new URLSearchParams({
    tab,
    q,
    laneId,
    days: days === 'all' ? '0' : days,
    page: String(page),
    ...(view ? { view } : {}),
    ...(sort ? { sort, dir } : {}),
  }).toString();
  const list = useApi<TripListRes>(`/trips?${query}`);
  const lanes = useApi<{ lanes: Lane[] }>('/lanes');
  const data = list.data;
  const filtered = !!(q || laneId || view || days !== (view ? 'all' : '30'));

  const book = (
    <LinkButton href="/shipments/new">
      + Book a shipment
    </LinkButton>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Shipments" subtitle="Every load you have booked, and what happens next." actions={book} />
      {view && (
        <div className="flex items-center gap-2 text-sm">
          <span className="rounded-full bg-brand-tint px-2.5 py-1 font-semibold text-brand-dark">
            Showing: {VIEW_LABEL[view] ?? view}
          </span>
          <Button size="sm" variant="ghost" onClick={() => setParams({ view: '' })}>
            Clear
          </Button>
        </div>
      )}
      <Card>
        <Tabs
          label="Shipment status"
          tabs={TRIP_TABS.map((t) => ({ ...t, count: data?.counts[t.id] }))}
          value={tab}
          onChange={(id) => setParams({ tab: id === 'all' ? '' : id })}
        />
        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        <Toolbar
          className="border-b border-line"
          count={data ? `${data.total} shipment${data.total === 1 ? '' : 's'}` : undefined}
          active={filtered}
          onClear={clearFilters}
        >
          <div className="relative w-full sm:w-72">
            <Icon name="search" size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              aria-label="Search shipments"
              value={search}
              onChange={(e) => onSearch(e.target.value)}
              placeholder="Shipment no., city, carrier, ref."
              className={`${inputClass()} ${CONTROL_HEIGHT} pl-8`}
            />
          </div>
          <FilterSelect
            label="Lane"
            value={laneId}
            onChange={(v) => setParams({ laneId: v })}
            options={[
              { value: '', label: 'All lanes' },
              ...(lanes.data?.lanes ?? []).map((l) => ({ value: l.id, label: `${l.origin} → ${l.destination} · ${truckLabel(l.truckType)}` })),
            ]}
          />
          <FilterSelect
            label="Booked in"
            value={days}
            defaultValue={view ? 'all' : '30'}
            onChange={(v) => setParams({ days: v === (view ? 'all' : '30') ? '' : v })}
            options={[
              { value: '7', label: 'Last 7 days' },
              { value: '30', label: 'Last 30 days' },
              { value: '90', label: 'Last 90 days' },
              { value: 'all', label: 'Any time' },
            ]}
          />
        </Toolbar>

        {list.loading && !data ? (
          <div className="p-5">
            <Skeleton />
          </div>
        ) : list.error ? (
          <EmptyState
            title="Couldn't load shipments"
            action={
              <Button variant="secondary" onClick={list.reload}>
                Try again
              </Button>
            }
          >
            {list.error}
          </EmptyState>
        ) : data && data.trips.length === 0 ? (
          filtered || tab !== 'all' ? (
            <EmptyState
              title="No shipments match"
              // With a filter on, the toolbar above already offers "Clear filters".
              action={
                !filtered && (
                  <Button variant="secondary" onClick={clearFilters}>
                    Clear filters
                  </Button>
                )
              }
            >
              Try another tab, or clear the search, lane and date filters.
            </EmptyState>
          ) : (
            <EmptyState title="No shipments yet" action={book}>
              Your shipments will appear here.
            </EmptyState>
          )
        ) : (
          data && (
            <>
              <DataTable
                label="Shipments"
                cards="compact"
                sort={sort ?? 'booked'}
                dir={sort ? dir : 'desc'}
                onSort={onSort}
                headers={[
                  { label: 'Shipment', sort: 'booked' },
                  'Lane and cargo',
                  { label: 'Pickup', sort: 'pickup' },
                  'Carrier',
                  { label: 'Status', sort: 'status' },
                  'Next step',
                  { label: 'Amount', sort: 'amount', align: 'right' },
                  { label: 'Actions', srOnly: true },
                ]}
              >
                {data.trips.map((t) => {
                  const lines = materialLines(t);
                  const action = shipperAction(t);
                  // The list shows what is carried; quantities are in the tooltip and on the shipment itself.
                  const names = t.materials?.length ? t.materials.map((m) => m.name) : lines;
                  const goods = names[0] ? `${names[0]}${names.length > 1 ? ` +${names.length - 1} more` : ''}` : '';
                  const load = [
                    truckLabel(t.truckType),
                    tonnes(t.weightTonnes),
                    t.oversized ? 'Oversized' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <tr key={t.id} onClick={() => router.push(`/shipments/${t.id}`)} className="cursor-pointer">
                      <td data-slot="title" className={`${td} ${nowrap} font-semibold`}>
                        <Link
                          href={`/shipments/${t.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center text-ink hover:text-brand-dark hover:underline touch:min-h-[44px]"
                        >
                          {t.number}
                        </Link>
                      </td>
                      <td data-slot="main" className={`${td} md:w-full md:max-w-0 md:min-w-[200px]`}>
                        <div className="min-w-0">
                          <div className="font-medium md:truncate">
                            {t.origin} → {t.destination}
                          </div>
                          {/* A long material name is shortened; the truck and weight stay. */}
                          <div className="flex flex-wrap text-xs text-ink-muted md:flex-nowrap" title={[...lines, load].join(' · ')}>
                            <span className="min-w-0 md:truncate">{goods}</span>
                            <span className="whitespace-nowrap">
                              {goods ? '\u00a0· ' : ''}
                              {load}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td data-slot="fact" data-label="Pickup" className={`${td} ${nowrap}`}>
                        <div>
                          {dateShort(t.pickupDate)}
                          {t.reportingAt && <div className="text-xs text-ink-muted">Report {timeIST(t.reportingAt)}</div>}
                        </div>
                      </td>
                      <td data-slot="fact" data-label="Carrier" className={`${td} md:min-w-[150px]`}>
                        {t.carrier ?? <span className="text-ink-muted">Not yet</span>}
                      </td>
                      <td data-slot="status" data-label="Status" className={td}>
                        <TripStatusChip status={t.status} />
                        {t.riskReason && (
                          <div className="mt-1 max-w-[180px] text-xs text-ink-muted" data-testid="risk-reason">
                            {riskText(t.riskReason)}
                          </div>
                        )}
                      </td>
                      <td data-slot="note" data-label="Next step" className={`${td} md:min-w-[170px] ${action ? 'font-medium text-ink' : 'text-ink-muted'}`}>
                        {t.nextStep}
                      </td>
                      <td data-slot="fact" data-label="Amount" className={`${td} ${num} font-semibold`}>
                        {t.amount != null ? rupees(t.amount) : '—'}
                      </td>
                      <td data-slot="actions" className={`${td} ${nowrap}`} onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          {action && (
                            <LinkButton href={`/shipments/${t.id}`} size="sm" variant="secondary">
                              {action}
                            </LinkButton>
                          )}
                          <Menu
                            label={`Actions for ${t.number}`}
                            items={[
                              { label: 'Open', href: `/shipments/${t.id}`, icon: 'arrow-right' },
                              { label: 'Repeat this shipment', href: `/shipments/new?repeat=${t.id}`, icon: 'repeat' },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </DataTable>
              <Pagination page={page} pageSize={data.pageSize} total={data.total} onPage={(p) => setParams({ page: String(p) })} />
            </>
          )
        )}
        </div>
      </Card>
    </div>
  );
}

export default function TripsPage() {
  return (
    <Suspense fallback={null}>
      <TripsInner />
    </Suspense>
  );
}
