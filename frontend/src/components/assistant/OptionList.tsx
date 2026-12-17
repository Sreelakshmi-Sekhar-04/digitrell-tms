'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Chip, TripStatusChip } from '@/components/ui/Chip';
import { BTN_PRIMARY_CLASS, INPUT_CLASS, TEXT } from '@/constants/assistant.styles';
import { safeHref } from '@/utils/assistant.utils';
import type { GuideChip } from '@/types/assistant.types';

/** More than this many rows get a filter box. */
export const FILTER_FROM = 8;

interface Props {
  items: GuideChip[];
  onPick: (chip: GuideChip) => void;
  disabled?: boolean;
  isSelected?: (chip: GuideChip) => boolean;
  isLive?: (chip: GuideChip) => boolean;
  onNavigate: () => void;
  /** A tick list: rows toggle, and Done sends all ticked. `extras` are ordinary rows below. */
  multi?: { items: GuideChip[]; extras?: GuideChip[]; onDone: (ticked: GuideChip[]) => void };
}

const ROW =
  'flex min-h-[38px] w-full min-w-0 items-center gap-2 border-b border-line-faint px-3.5 py-1.5 text-left last:border-b-0 hover:bg-brand-tint focus-visible:bg-brand-tint focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 [@media(pointer:coarse)]:min-h-[44px]';

/** The expanded More options: every remaining choice in one compact column, like a list message. It scrolls inside 240 px. */
export function OptionList({ items, onPick, disabled, isSelected, isLive, onNavigate, multi }: Props) {
  const [q, setQ] = useState('');
  const [ticked, setTicked] = useState<string[]>([]);
  const rows = multi ? multi.items : items;
  const needle = q.trim().toLowerCase();
  const list = needle ? rows.filter((c) => `${c.label} ${c.sub ?? ''}`.toLowerCase().includes(needle)) : rows;
  const extras = multi?.extras ?? [];

  const row = (c: GuideChip, tick: boolean) => {
    const on = tick ? ticked.includes(c.label) : !!isSelected?.(c);
    const off = disabled || (isLive ? !isLive(c) : false);
    const body = (
      <>
        {tick && (
          <span aria-hidden="true" className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border text-[12px] font-bold ${on ? 'border-brand bg-brand text-white' : 'border-line-strong bg-white'}`}>
            {on ? '✓' : ''}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${TEXT.option} font-medium text-ink`}>{c.label}</span>
          {c.sub && <span className={`block truncate ${TEXT.meta} text-ink-muted`}>{c.sub}</span>}
          {c.record?.meta && <span className={`block truncate ${TEXT.meta} text-ink-muted`}>{c.record.meta}</span>}
        </span>
        {c.record?.status && <TripStatusChip status={c.record.status} />}
        {c.record?.badge && <Chip tone={c.record.tone}>{c.record.badge}</Chip>}
        {(c.hint || c.suggested) && (
          <span className={`shrink-0 ${TEXT.small} font-semibold text-brand-dark`}>{[c.hint, c.suggested ? 'Suggested' : ''].filter(Boolean).join(' · ')}</span>
        )}
        {on && !tick && <span aria-hidden="true" className="shrink-0 font-bold text-brand">✓</span>}
      </>
    );
    if (c.kind === 'link') {
      const href = safeHref(c.href);
      return href ? (
        <Link key={c.label} href={href} onClick={onNavigate} data-testid="assistant-list-option" data-value={c.label} className={ROW}>
          {body}
          <span aria-hidden="true">→</span>
        </Link>
      ) : null;
    }
    return (
      <button
        key={c.label}
        type="button"
        role={tick ? 'checkbox' : undefined}
        aria-checked={tick ? on : undefined}
        aria-pressed={tick ? undefined : on}
        disabled={off || (!tick && !c.intent)}
        onClick={() => (tick ? setTicked((t) => (t.includes(c.label) ? t.filter((x) => x !== c.label) : [...t, c.label])) : onPick(c))}
        data-testid="assistant-list-option"
        data-value={c.label}
        className={ROW}
      >
        {body}
      </button>
    );
  };

  return (
    <div className="mt-1.5 overflow-hidden rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(23,33,43,.05)]" data-testid="assistant-list-wrap">
      {rows.length > FILTER_FROM && (
        <div className="border-b border-line p-1.5">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter options"
            aria-label="Filter options"
            data-testid="assistant-list-filter"
            className={`${INPUT_CLASS} !h-8`}
          />
        </div>
      )}
      <div role="group" aria-label="More options" data-testid="assistant-list" className="max-h-[240px] overflow-y-auto overscroll-contain">
        {list.length === 0 ? <p className={`px-3 py-2 ${TEXT.small} text-ink-muted`}>Nothing matches “{q.trim()}”.</p> : list.map((c) => row(c, !!multi))}
        {extras.map((c) => row(c, false))}
      </div>
      {multi && (
        <div className="flex items-center justify-between gap-2 border-t border-line bg-canvas p-1.5">
          <span className={`${TEXT.small} text-ink-muted`}>{ticked.length ? `${ticked.length} chosen` : 'Tick one or more'}</span>
          <button
            type="button"
            disabled={disabled || ticked.length === 0}
            onClick={() => multi.onDone(multi.items.filter((c) => ticked.includes(c.label)))}
            data-testid="assistant-list-done"
            className={BTN_PRIMARY_CLASS}
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}
