'use client';

import Link from 'next/link';
import type { AvailCell, AvailRow } from '@/types/carrier.types';
import { Chip, type Tone } from '@/components/ui/Chip';

export type St = AvailCell['status'];

/** Assigned = red, free = plain, blocked papers = amber with a warning mark, leave and inactive = greyed and disabled. */
export const TONE: Record<St, Tone> = { FREE: 'neutral', BUSY: 'danger', BLOCKED: 'action', LEAVE: 'neutral', INACTIVE: 'neutral' };
export const LABEL: Record<St, string> = { FREE: 'Free', BUSY: 'Assigned', BLOCKED: 'Blocked', LEAVE: 'On leave', INACTIVE: 'Inactive' };
const MEANING: Record<St, string> = {
  BUSY: 'On a shipment',
  FREE: 'Available',
  BLOCKED: 'Papers or licence expired',
  LEAVE: 'Driver away',
  INACTIVE: 'Not in service',
};
const CELL: Record<St, string> = {
  FREE: 'bg-surface text-ink-muted border-line',
  BUSY: 'bg-tone-danger-bg text-tone-danger-ink border-tone-danger-line font-semibold',
  BLOCKED: 'bg-tone-action-bg text-tone-action-ink border-tone-action-line font-semibold',
  LEAVE: 'bg-[repeating-linear-gradient(135deg,theme(colors.hover),theme(colors.hover)_5px,theme(colors.line.DEFAULT)_5px,theme(colors.line.DEFAULT)_10px)] text-ink-muted border-line opacity-70',
  INACTIVE: 'bg-hover text-ink-muted border-line opacity-70',
};
const disabled = (s: St) => s === 'LEAVE' || s === 'INACTIVE';
const COLS = 'grid grid-cols-[164px_repeat(7,minmax(76px,1fr))] sm:grid-cols-[230px_repeat(7,minmax(72px,1fr))]';

const dayParts = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  const o = { timeZone: 'UTC' } as const;
  return { wd: d.toLocaleDateString('en-IN', { weekday: 'short', ...o }), dm: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...o }) };
};
const dayName = (iso: string) => {
  const p = dayParts(iso);
  return `${p.wd}, ${p.dm}`;
};

/** Slim colour key, shown inside the card above the grid. */
export function Legend() {
  return (
    <ul aria-label="Colour key" data-testid="avail-legend" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted sm:justify-end">
      {(['BUSY', 'FREE', 'BLOCKED', 'LEAVE'] as const).map((k) => (
        <li key={k} className="flex items-center gap-1.5" title={MEANING[k]}>
          <span aria-hidden className={`inline-flex h-4 w-4 items-center justify-center rounded border text-2xs ${CELL[k]}`}>{k === 'BLOCKED' ? '⚠' : ''}</span>
          <span className="font-semibold text-ink">{LABEL[k]}</span>
          <span className="hidden lg:inline">{MEANING[k].toLowerCase()}</span>
        </li>
      ))}
    </ul>
  );
}

/** Count tiles for the active tab; tapping one toggles that status filter. */
export function Tiles({ statuses, counts, selected, onToggle, onAll, total }: {
  statuses: St[];
  counts: Record<string, number>;
  selected: string[];
  onToggle: (s: St) => void;
  onAll: () => void;
  total: number;
}) {
  const base = 'inline-flex min-h-[32px] items-center gap-1.5 whitespace-nowrap rounded-btn border px-2.5 text-xs touch:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand';
  const on = 'border-brand bg-brand-tint ring-1 ring-brand';
  return (
    <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
      <button type="button" aria-pressed={selected.length === 0} onClick={onAll} data-testid="avail-status-all" className={`${base} ${selected.length === 0 ? on : 'border-line bg-surface'}`}>
        <span className="text-lg font-semibold leading-none text-ink">{total}</span>
        <span className="text-xs font-semibold text-ink-muted">All</span>
      </button>
      {statuses.map((st) => (
        <button
          key={st}
          type="button"
          aria-pressed={selected.includes(st)}
          onClick={() => onToggle(st)}
          data-testid={`avail-status-${st}`}
          className={`${base} ${selected.includes(st) ? on : 'border-line bg-surface'}`}
        >
          <span className={`text-lg font-semibold leading-none ${st === 'BUSY' ? 'text-tone-danger-ink' : st === 'BLOCKED' ? 'text-tone-action-ink' : 'text-ink'}`}>{counts[st] ?? 0}</span>
          <span className="text-xs font-semibold text-ink-muted">{st === 'BLOCKED' ? '⚠ ' : ''}{LABEL[st]}</span>
        </button>
      ))}
    </div>
  );
}

function Cell({ c, who }: { c: AvailCell; who: string }) {
  const cls = `flex h-9 w-full items-center justify-center rounded-md border px-1 text-center text-2xs leading-tight touch:h-11 ${CELL[c.status]}`;
  const title = `${dayName(c.date)}: ${c.note}`;
  if (c.status === 'BUSY' && c.tripId) {
    return (
      <Link
        href={`/carrier/shipments/${c.tripId}`}
        title={title}
        aria-label={`${who}, ${title}. Open ${c.tripNumber}`}
        data-testid="avail-busy-cell"
        data-status="BUSY"
        className={`${cls} hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand`}
      >
        <span className="max-w-full truncate underline-offset-2 hover:underline">{c.tripNumber}</span>
      </Link>
    );
  }
  return (
    <span role="img" title={title} aria-label={`${who}, ${title}`} aria-disabled={disabled(c.status) ? true : undefined} data-status={c.status} className={cls}>
      {c.status === 'BLOCKED' ? '⚠ Blocked' : c.status === 'LEAVE' ? 'Leave' : c.status === 'BUSY' ? 'Assigned' : c.status === 'INACTIVE' ? 'Off' : <span aria-hidden>—</span>}
    </span>
  );
}

function Row({ title, sub, row }: { title: string; sub: string; row: AvailRow }) {
  const off = disabled(row.status);
  const bg = off ? 'bg-subtle' : 'bg-surface';
  return (
    <li className={`${COLS} border-b border-line-faint last:border-0 ${bg} ${off ? 'text-ink-muted' : ''}`} data-testid="avail-row" data-status={row.status} aria-disabled={off ? true : undefined}>
      <div className={`sticky left-0 z-10 flex min-w-0 flex-col justify-center gap-0.5 border-r border-line-faint px-3 py-1.5 ${bg}`}>
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="whitespace-nowrap text-sm font-semibold text-ink">{title}</span>
          <span data-testid="avail-status" data-status={row.status} title={row.note} className="w-fit">
            <Chip tone={TONE[row.status]}>{row.status === 'BLOCKED' ? '⚠ ' : ''}{LABEL[row.status]}</Chip>
          </span>
        </span>
        <span className="truncate text-xs text-ink-muted" title={sub}>{sub}</span>
        {(row.status !== 'FREE' || row.note.startsWith('Free until')) && <span className="line-clamp-2 text-2xs text-ink-muted">{row.note}</span>}
      </div>
      <ul className="contents" aria-label={`Next days for ${title}`} data-testid="avail-strip">
        {row.cells.map((c) => (
          <li key={c.date} className="flex items-center p-0.5">
            <Cell c={c} who={title} />
          </li>
        ))}
      </ul>
    </li>
  );
}

/** One shared day header, then a row a truck or driver. Scrolls inside its own box; the first column stays put. */
export function AvailabilityGrid({ days, rows, today, chosen, empty }: {
  days: string[];
  rows: { id: string; title: string; sub: string; row: AvailRow }[];
  today: string;
  chosen: string;
  empty: React.ReactNode;
}) {
  return (
    <div className="max-h-[70vh] overflow-auto" data-testid="avail-scroll" tabIndex={0} role="region" aria-label="Availability grid, scrolls sideways">
      <div className="min-w-[700px] sm:min-w-[780px]">
        <div className={`${COLS} sticky top-0 z-20 border-b border-line bg-brand-soft text-xs`} aria-hidden>
          <div className="sticky left-0 z-10 bg-brand-soft px-3 py-2 font-semibold text-ink-muted">Name</div>
          {days.map((iso) => {
            const p = dayParts(iso);
            const isChosen = iso === chosen;
            return (
              <div key={iso} className={`px-1 py-1.5 text-center ${isChosen ? 'bg-brand text-white' : iso === today ? 'bg-brand-tint text-brand-dark' : 'text-ink-muted'}`}>
                <div className="font-semibold">{p.wd}</div>
                <div className="text-2xs">{p.dm}{iso === today ? ' · today' : ''}</div>
              </div>
            );
          })}
        </div>
        <ul>
          {rows.map((r) => (
            <Row key={r.id} title={r.title} sub={r.sub} row={r.row} />
          ))}
          {rows.length === 0 && empty}
        </ul>
      </div>
    </div>
  );
}
