'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { useApi } from '@/hooks/useApi';
import { LEAVE_STATUS_UI } from '@/constants/driver.constants';
import { istDate } from '@/utils/date.utils';
import { prettyDate } from '@/utils/format.utils';
import type { DriverCalendar as Cal } from '@/types/driver.types';

/**
 * Same colour language as the carrier's availability grid: red = Assigned, grey hatched = On leave.
 * A requested leave is dashed. A trip that is still on the road (no end day) is solid up to today,
 * then a lighter dashed "still on trip" for the days after.
 */
const CELL = {
  FREE: 'bg-surface text-ink',
  BUSY: 'bg-tone-danger-bg text-tone-danger-ink font-semibold',
  OPEN: 'bg-surface text-tone-danger-ink border border-dashed border-tone-danger-line',
  LEAVE: 'bg-[repeating-linear-gradient(135deg,theme(colors.hover),theme(colors.hover)_5px,theme(colors.line.DEFAULT)_5px,theme(colors.line.DEFAULT)_10px)] text-ink-soft font-semibold',
  REQUESTED: 'bg-surface text-ink-soft border border-dashed border-line-strong',
} as const;
type St = keyof typeof CELL;
const NAME: Record<St, string> = { FREE: 'Free', BUSY: 'On trip', OPEN: 'Still on trip', LEAVE: 'On leave', REQUESTED: 'Leave requested' };
const TAG: Partial<Record<St, string>> = { LEAVE: 'Leave', REQUESTED: 'Asked' };
const LEGEND: { k: St; label: string }[] = [
  { k: 'BUSY', label: 'Trip' },
  { k: 'LEAVE', label: 'Leave' },
  { k: 'REQUESTED', label: 'Asked' },
];
const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const shift = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const prettyDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const range = (from: string, to: string) => (from === to ? prettyDate(from) : `${prettyDate(from)} to ${prettyDate(to)}`);
const BAND: St[] = ['BUSY', 'OPEN', 'LEAVE'];

/** The driver's own month: trips, leave and free days, with a short summary. Tap a day for its trips or leave. */
export function DriverCalendar({ onAskLeave }: { onAskLeave?: (date: string) => void }) {
  const today = istDate();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  const { data, loading, error, reload } = useApi<Cal>(`/driver/calendar?month=${month}`);
  const cal = data?.month === month ? data : null;

  const { cells, days, count } = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Monday first
    const list = Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
    const info = new Map<string, { st: St; trips: Cal['trips']; leaves: Cal['leaves'] }>();
    const count = { BUSY: 0, OPEN: 0, LEAVE: 0, FREE: 0 };
    for (const d of list) {
      const trips = (cal?.trips ?? []).filter((t) => t.from <= d && t.to >= d);
      const leaves = (cal?.leaves ?? []).filter((l) => (l.status === 'APPROVED' || l.status === 'PENDING') && l.from <= d && l.to >= d);
      const approved = leaves.some((l) => l.status === 'APPROVED');
      const st: St = trips.length ? 'BUSY' : approved ? 'LEAVE' : leaves.length ? 'REQUESTED' : 'FREE';
      info.set(d, { trips, leaves, st });
      count[st === 'REQUESTED' ? 'FREE' : st]++;
    }
    return { cells: [...Array<null>(lead).fill(null), ...list], days: info, count };
  }, [cal, month, today]);

  const sel = picked && picked.startsWith(month) ? days.get(picked) : null;
  const go = (by: number) => {
    setMonth(shift(month, by));
    setPicked(null);
  };
  const title = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const stAt = (i: number) => {
    const d = cells[i];
    return d ? days.get(d)?.st : undefined;
  };

  return (
    <Card className="p-3" data-testid="driver-calendar">
      <h2 className="text-lg font-bold">My schedule</h2>
      {cal && (
        <p className="mt-1 text-sm text-ink-soft" data-testid="cal-summary">
          <b>{count.BUSY}</b> {count.BUSY === 1 ? 'day' : 'days'} on trips · <b>{count.LEAVE}</b> on leave · <b>{count.FREE}</b> free
        </p>
      )}
      <div className="mt-3 flex items-center justify-between gap-2">
        <Button variant="secondary" size="sm" className="min-h-[44px] min-w-[44px]" aria-label="Previous month" onClick={() => go(-1)} data-testid="cal-prev">
          ‹
        </Button>
        <h3 aria-live="polite" className="text-base font-bold" data-testid="cal-title">{title}</h3>
        <Button variant="secondary" size="sm" className="min-h-[44px] min-w-[44px]" aria-label="Next month" onClick={() => go(1)} data-testid="cal-next">
          ›
        </Button>
      </div>
      <ul aria-label="Colour key" className="mt-2 flex items-center justify-between gap-1 text-2xs text-ink-muted" data-testid="cal-legend">
        {LEGEND.map(({ k, label }) => (
          <li key={k} className="flex items-center gap-1 whitespace-nowrap">
            <span aria-hidden className={`inline-block h-3.5 w-3.5 rounded-[4px] ${CELL[k]}`} />
            <span className="font-semibold text-ink">{label}</span>
          </li>
        ))}
      </ul>
      {error && !cal ? (
        <div className="mt-3">
          <p role="alert" className="text-sm font-semibold text-tone-danger">{error}</p>
          <Button variant="secondary" className="mt-2" onClick={reload}>Try again</Button>
        </div>
      ) : (
        <div className="mt-3" aria-busy={loading && !cal}>
          <div className="grid grid-cols-7 text-center text-2xs font-semibold text-ink-muted" aria-hidden>
            {WEEK.map((w, i) => <div key={i}>{w}</div>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-y-1" role="grid" aria-label={`Calendar for ${title}`}>
            {cells.map((d, i) => {
              if (!d) return <div key={`b${i}`} />;
              const c = days.get(d)!;
              const on = d === picked;
              const isToday = d === today;
              const col = i % 7;
              const band = BAND.includes(c.st);
              const joinL = band && col > 0 && stAt(i - 1) === c.st;
              const joinR = band && col < 6 && stAt(i + 1) === c.st;
              const shape = band ? `${joinL ? 'rounded-l-none' : 'rounded-l-lg ml-0.5'} ${joinR ? 'rounded-r-none' : 'rounded-r-lg mr-0.5'}` : 'rounded-lg mx-0.5';
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={`${prettyDay(d)}${isToday ? ' (today)' : ''}: ${NAME[c.st]}${c.trips.length ? `, ${c.trips.map((t) => t.number).join(', ')}` : ''}`}
                  data-testid="cal-day"
                  data-date={d}
                  data-status={c.st}
                  onClick={() => setPicked(on ? null : d)}
                  className="group flex min-h-[44px] items-stretch px-0 py-0 focus-visible:outline-none"
                >
                  <span
                    className={`relative flex w-full flex-col items-center justify-center text-sm group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-brand ${shape} ${CELL[c.st]} ${on ? 'ring-2 ring-inset ring-ink' : ''}`}
                  >
                    <span className={isToday ? 'flex h-6 min-w-[24px] items-center justify-center rounded-full bg-brand px-1 font-bold text-white' : ''}>
                      {Number(d.slice(8))}
                    </span>
                    {TAG[c.st] ? (
                      <span className="text-[9px] font-bold uppercase leading-none tracking-wide">{TAG[c.st]}</span>
                    ) : c.trips.length ? (
                      <span aria-hidden className={`mt-0.5 h-1 w-1 rounded-full ${c.st === 'BUSY' ? 'bg-tone-danger' : 'bg-tone-danger-line'}`} />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
          {loading && !cal && <Skeleton lines={1} />}
        </div>
      )}
      {sel && picked && (
        <div className="mt-3 rounded-card border border-line bg-brand-soft p-3" data-testid="cal-detail" aria-live="polite">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold">{prettyDay(picked)}</p>
              {picked === today && <p className="text-xs text-ink-muted">Today</p>}
            </div>
            <Chip tone={sel.st === 'BUSY' ? 'danger' : sel.st === 'LEAVE' ? 'success' : 'neutral'}>{NAME[sel.st]}</Chip>
          </div>
          {sel.trips.map((t) => (
            <div key={t.id} className="mt-2 flex items-center justify-between gap-2 rounded-md border border-line bg-surface p-2 pl-3">
              <div className="min-w-0 text-sm">
                <p className="font-bold">{t.number}</p>
                <p className="break-words text-ink-soft">{t.route}{t.delivered ? ' · delivered' : ''}</p>
                {t.late && <span data-testid="cal-late" className="mt-1 inline-block"><Chip tone="danger">Late · on the road</Chip></span>}
              </div>
              <Link
                href={`/driver/trips/${t.id}`}
                data-testid="cal-trip"
                aria-label={`Open trip ${t.number}`}
                className="flex min-h-[44px] shrink-0 items-center rounded-md px-3 text-sm font-bold text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              >
                Open trip ›
              </Link>
            </div>
          ))}
          {sel.leaves.map((l) => (
            <div key={l.id} data-testid="cal-leave" className="mt-2 rounded-md border border-line bg-surface p-2 pl-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{range(l.from, l.to)}</span>
                <Chip tone={LEAVE_STATUS_UI[l.status].tone}>{LEAVE_STATUS_UI[l.status].label}</Chip>
              </div>
              {l.reason && <p className="mt-1 break-words text-ink-soft">{l.reason.replace(/^DEMO leave: /, '')}</p>}
            </div>
          ))}
          {!sel.trips.length && !sel.leaves.length && <p className="mt-2 text-sm text-ink-soft">Nothing planned. You are free.</p>}
          {onAskLeave && !sel.trips.length && picked >= today && (
            <Button variant="secondary" className="mt-2 w-full" data-testid="cal-ask-leave" onClick={() => onAskLeave(picked)}>
              Ask for leave from {prettyDate(picked)}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
