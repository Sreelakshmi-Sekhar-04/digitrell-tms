'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ApiError, api } from '@/lib/api';
import { onDataChange } from '@/lib/dataSync';
import { istDate, nowIstLocal } from '@/utils/date.utils';
import type { FleetAvailability } from '@/types/carrier.types';
import { Card, PageHeader, Skeleton } from '@/components/ui/Card';
import { AvailabilityGrid, Legend, Tiles, type St } from '@/components/carrier/AvailabilityGrid';
import { Tabs } from '@/components/ui/Tabs';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';

type TabId = 'trucks' | 'drivers';
const TRUCK_STATUSES: St[] = ['FREE', 'BUSY', 'BLOCKED', 'INACTIVE'];
const DRIVER_STATUSES: St[] = ['FREE', 'BUSY', 'LEAVE', 'BLOCKED', 'INACTIVE'];
const FILTER_KEYS = ['ts', 'tt', 'tc', 'tq', 'ds', 'dl', 'dx', 'dq'] as const;
/** A date-time-local value for now plus some days, in India time. */
const quick = (days: number) => (days === 0 ? nowIstLocal() : `${istDate(days)}T09:00`);
const field = 'min-h-[44px] rounded-btn border border-line-strong bg-white px-3 text-sm text-ink';

/** The filters of one tab, kept in the URL: status chips (several at once), the selects, a search box. */
function Filters({ tab, drivers, trucks, get, set }: {
  tab: TabId;
  drivers: FleetAvailability['drivers'];
  trucks: FleetAvailability['trucks'];
  get: (k: string) => string;
  set: (k: string, v: string) => void;
}) {
  const k = { q: tab === 'trucks' ? 'tq' : 'dq' };
  const types = [...new Set(trucks.map((t) => t.truckType))].sort();
  const classes = [...new Set(drivers.map((d) => d.licenceClass).filter((c): c is string => !!c))].sort();
  return (
    <div className="flex flex-col gap-3" data-testid={`avail-filters-${tab}`}>
      <div className="flex flex-wrap items-end gap-3">
        {tab === 'trucks' ? (
          <>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Truck type
              <select value={get('tt')} onChange={(e) => set('tt', e.target.value)} data-testid="avail-type" className={field}>
                <option value="">All types</option>
                {types.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Capacity (min tonnes)
              <input type="number" min={0} step="0.5" value={get('tc')} onChange={(e) => set('tc', e.target.value)} data-testid="avail-capacity" className={`${field} w-36`} />
            </label>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              Licence class
              <select value={get('dl')} onChange={(e) => set('dl', e.target.value)} data-testid="avail-licence" className={field}>
                <option value="">All classes</option>
                {classes.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex min-h-[44px] items-center gap-2 text-sm">
              <input type="checkbox" checked={get('dx') === '1'} onChange={(e) => set('dx', e.target.checked ? '1' : '')} data-testid="avail-expiring" />
              Licence expires within 30 days
            </label>
          </>
        )}
        <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs text-ink-muted">
          {tab === 'trucks' ? 'Search truck number' : 'Search name or phone'}
          <input type="search" value={get(k.q)} onChange={(e) => set(k.q, e.target.value)} data-testid="avail-search" className={field} />
        </label>
      </div>
    </div>
  );
}

/** Which trucks and drivers are free on a date and time, and the next seven days at a glance. */
function AvailabilityView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: TabId = params.get('tab') === 'drivers' ? 'drivers' : 'trucks';
  const get = (k: string) => params.get(k) ?? '';
  // Next updates the address a moment after replace(); keep our own latest copy so quick changes never overwrite each other.
  const latest = useRef(params.toString());
  useEffect(() => {
    latest.current = params.toString();
  }, [params]);
  const push = (p: URLSearchParams) => {
    latest.current = p.toString();
    router.replace(`${pathname}?${latest.current}`, { scroll: false });
  };
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(latest.current);
    if (v) p.set(k, v);
    else p.delete(k);
    push(p);
  };
  const [at, setAt] = useState(nowIstLocal());
  const [filtersOpen, setFiltersOpen] = useState(false);
  // One copy of the filters at a time: inline on wide screens, in the drawer on phones.
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const q = window.matchMedia('(min-width: 768px)');
    const on = () => setWide(q.matches);
    on();
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  const iso = at ? new Date(`${at}:00+05:30`).toISOString() : '';
  const path = iso ? `/carrier/fleet/availability?days=7&at=${encodeURIComponent(iso)}` : null;
  const [d, setD] = useState<FleetAvailability | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  // A change elsewhere (a page, the chat, another tab) reads the grid again without the loading state.
  const [tick, setTick] = useState(0);
  const quietNext = useRef(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const off = onDataChange(() => {
      if (t) return;
      t = setTimeout(() => {
        t = null;
        quietNext.current = true;
        setTick((n) => n + 1);
      }, 250);
    });
    return () => {
      off();
      if (t) clearTimeout(t);
    };
  }, []);
  // Latest choice wins: a slow answer for an earlier date never replaces a newer one.
  useEffect(() => {
    if (!path) return;
    let stale = false;
    if (!quietNext.current) setLoading(true);
    quietNext.current = false;
    api<FleetAvailability>(path)
      .then((r) => {
        if (stale) return;
        setD(r);
        setError('');
      })
      .catch((e) => !stale && setError(e instanceof ApiError ? e.body.message : 'Something went wrong. Please try again.'))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [path, tick]);

  const statuses = (tab === 'trucks' ? get('ts') : get('ds')).split(',').filter(Boolean);
  const minKg = Number(get('tc')) * 1000;
  const tq = get('tq').trim().toLowerCase().replace(/\s+/g, '');
  const dq = get('dq').trim().toLowerCase();
  const soon = Date.now() + 30 * 86_400_000;
  const trucks = useMemo(
    () =>
      (d?.trucks ?? []).filter(
        (t) =>
          (!statuses.length || statuses.includes(t.status)) &&
          (!get('tt') || t.truckType === get('tt')) &&
          (!(minKg > 0) || (t.capacityKg ?? 0) >= minKg) &&
          (!tq || t.number.toLowerCase().replace(/\s+/g, '').includes(tq)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d, params],
  );
  const drivers = useMemo(
    () =>
      (d?.drivers ?? []).filter(
        (r) =>
          (!statuses.length || statuses.includes(r.status)) &&
          (!get('dl') || r.licenceClass === get('dl')) &&
          (get('dx') !== '1' || (!!r.licenceExpiry && new Date(r.licenceExpiry).getTime() <= soon)) &&
          (!dq || r.name.toLowerCase().includes(dq) || r.phone.replace(/\D/g, '').includes(dq.replace(/\D/g, '') || '\u0000') || r.phone.includes(dq)),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d, params],
  );
  const keys = tab === 'trucks' ? ['ts', 'tt', 'tc', 'tq'] : ['ds', 'dl', 'dx', 'dq'];
  const active = keys.filter((k) => get(k)).length;
  const clear = () => {
    const p = new URLSearchParams(latest.current);
    keys.forEach((k) => p.delete(k));
    push(p);
  };
  const shown = tab === 'trucks' ? trucks : drivers;
  const total = tab === 'trucks' ? (d?.trucks.length ?? 0) : (d?.drivers.length ?? 0);
  const noun = tab === 'trucks' ? 'truck' : 'driver';
  void FILTER_KEYS;
  const sKey = tab === 'trucks' ? 'ts' : 'ds';
  const tally: Record<string, number> = {};
  for (const r of (tab === 'trucks' ? d?.trucks : d?.drivers) ?? []) tally[r.status] = (tally[r.status] ?? 0) + 1;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Truck and driver availability"
        subtitle="Pick a date and time (India time) to see who is free, and the next seven days at a glance."
        actions={
          <Link href="/carrier/fleet" className="text-sm font-semibold text-brand-dark hover:underline">
            ← Carrier management
          </Link>
        }
      />
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <label className="flex flex-col gap-1 text-xs text-ink-muted">
          Date and time
          <input
            type="datetime-local"
            value={at}
            onChange={(e) => setAt(e.target.value)}
            data-testid="avail-at"
            className="min-h-[44px] rounded-btn border border-line-strong px-3 text-sm text-ink"
          />
        </label>
        <div role="group" aria-label="Quick dates" className="flex flex-wrap gap-2">
          {([['Today', 0], ['Tomorrow', 1], ['Next week', 7]] as const).map(([label, n]) => (
            <Button key={label} type="button" variant="secondary" onClick={() => setAt(quick(n))} data-testid={`avail-quick-${n}`}>
              {label}
            </Button>
          ))}
        </div>
      </Card>

      {loading && !d && <Skeleton lines={5} />}
      {error && <p role="alert" className="text-sm text-tone-danger">{error}</p>}
      {d && (
        <>
          <p className="sr-only" data-testid="avail-counts">
            {d.counts.trucksFree} of {d.counts.trucks} trucks free · {d.counts.driversFree} of {d.counts.drivers} drivers free
          </p>
          <Card className="min-w-0 overflow-hidden">
            <Tabs
              label="Trucks or drivers"
              value={tab}
              onChange={(id) => set('tab', id)}
              tabs={[
                { id: 'trucks', label: `Trucks (${d.counts.trucksFree} of ${d.counts.trucks} free)` },
                { id: 'drivers', label: `Drivers (${d.counts.driversFree} of ${d.counts.drivers} free)` },
              ]}
            />
            <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
              <div className="flex flex-col gap-3 border-b border-line px-4 py-3">
                <Tiles
                  statuses={tab === 'trucks' ? TRUCK_STATUSES : DRIVER_STATUSES}
                  counts={tally}
                  selected={statuses}
                  total={total}
                  onAll={() => set(sKey, '')}
                  onToggle={(st) => set(sKey, statuses.includes(st) ? statuses.filter((x) => x !== st).join(',') : [...statuses, st].join(','))}
                />
                <Legend />
              </div>
              <div className="border-b border-line px-4 py-3">
                {wide ? (
                  <Filters tab={tab} drivers={d.drivers} trucks={d.trucks} get={get} set={set} />
                ) : (
                  <Button type="button" variant="secondary" onClick={() => setFiltersOpen(true)} data-testid="avail-filters-open">
                    Filters{active ? ` (${active})` : ''}
                  </Button>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                  <span data-testid="avail-showing" className="font-semibold">
                    Showing {shown.length} of {total} {noun}s
                  </span>
                  {active > 0 && (
                    <button type="button" onClick={clear} data-testid="avail-clear" className="font-semibold text-brand-dark underline">
                      Clear filters
                    </button>
                  )}
                </div>
              </div>
              <AvailabilityGrid
                days={d.days.length ? d.days : (d.trucks[0]?.cells ?? d.drivers[0]?.cells ?? []).map((c) => c.date)}
                today={istDate(0)}
                chosen={at.slice(0, 10)}
                rows={
                  tab === 'trucks'
                    ? trucks.map((t) => ({ id: t.id, title: t.number, sub: `${t.truckType}${t.usualDriver ? ` · usual driver ${t.usualDriver}` : ''}`, row: t }))
                    : drivers.map((r) => ({ id: r.id, title: r.name, sub: r.licenceClass ?? 'no licence', row: r }))
                }
                empty={
                  <li className="px-4 py-5 text-sm text-ink-muted" data-testid="avail-empty">
                    No {noun} matches these filters.{' '}
                    {active > 0 && (
                      <button type="button" onClick={clear} className="font-semibold text-brand-dark underline">
                        Clear
                      </button>
                    )}
                  </li>
                }
              />
            </div>
          </Card>
          {!wide && (
          <Drawer
            open={filtersOpen}
            title={`Filter ${noun}s`}
            onClose={() => setFiltersOpen(false)}
            footer={
              <>
                <Button type="button" onClick={() => setFiltersOpen(false)} data-testid="avail-filters-done">
                  Show {shown.length} {noun}s
                </Button>
                {active > 0 && (
                  <Button type="button" variant="secondary" onClick={clear}>
                    Clear filters
                  </Button>
                )}
              </>
            }
          >
            <Filters tab={tab} drivers={d.drivers} trucks={d.trucks} get={get} set={set} />
          </Drawer>
          )}
        </>
      )}
    </div>
  );
}

export default function AvailabilityPage() {
  return (
    <Suspense fallback={<Skeleton lines={5} />}>
      <AvailabilityView />
    </Suspense>
  );
}
