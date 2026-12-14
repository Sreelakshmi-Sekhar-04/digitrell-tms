'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Chip, TripStatusChip } from '@/components/ui/Chip';
import { safeHref } from '@/utils/assistant.utils';
import { CHIP_CLASS } from './SuggestionChips';
import type { GuideBlock as Block, GuideIntent, GuideOption } from '@/types/assistant.types';

interface Props {
  block: Block;
  /** Runs a tapped option; `said` is the text for the user's bubble. */
  onPick: (intent: GuideIntent, said: string) => void;
  onNavigate: () => void;
  disabled?: boolean;
}

const NAV_CLASS =
  'inline-flex min-h-[36px] items-center rounded-full border border-line bg-canvas px-3 text-[13px] text-ink-soft hover:border-brand hover:bg-brand-tint hover:text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60';
const LINK_CLASS =
  'inline-flex min-h-[40px] items-center gap-1.5 rounded-btn border border-line-strong bg-white px-3.5 text-[13.5px] font-semibold text-ink hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';
const PRIMARY_LINK_CLASS =
  'inline-flex min-h-[40px] items-center gap-1.5 rounded-btn bg-brand px-3.5 text-[13.5px] font-semibold text-white hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';

/** The click-first part of an assistant reply: options, records, a summary card, page links and navigation. */
export function GuideBlock({ block, onPick, onNavigate, disabled }: Props) {
  const [q, setQ] = useState('');
  const pick = (o: GuideOption) => onPick(o.intent, o.label.replace(/^← /, ''));
  const search = block.search;

  return (
    <div className="mt-2 flex flex-col gap-2.5" data-testid="assistant-guide">
      {block.detail && (
        <section
          data-testid="assistant-guide-detail"
          aria-label={block.detail.title}
          className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm"
        >
          <header className="flex flex-wrap items-center gap-2 border-b border-line bg-brand-soft px-4 py-2.5">
            <h4 className="text-[14px] font-bold text-ink">{block.detail.title}</h4>
            {block.detail.status && <TripStatusChip status={block.detail.status} />}
            {block.detail.badge && <Chip tone={block.detail.tone}>{block.detail.badge}</Chip>}
          </header>
          <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 px-4 py-2.5 text-[13px]">
            {block.detail.lines.map((l) => (
              <div key={l.label} className="contents" data-testid="assistant-guide-line">
                <dt className="text-ink-muted">{l.label}</dt>
                <dd className="min-w-0 break-words font-medium text-ink">{l.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {block.records && block.records.length > 0 && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Results">
          {block.records.map((r) => (
            <li key={r.id} className="min-w-0">
              <button
                type="button"
                disabled={disabled || !r.intent}
                onClick={() => r.intent && onPick(r.intent, r.title)}
                data-testid="assistant-guide-record"
                className="flex h-full w-full min-w-0 flex-col gap-1 rounded-xl border border-line bg-white px-3.5 py-2.5 text-left shadow-sm transition hover:border-brand hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:opacity-70"
              >
                <span className="flex w-full flex-wrap items-center justify-between gap-1.5">
                  <span className="truncate text-[14px] font-semibold text-ink">{r.title}</span>
                  {r.status && <TripStatusChip status={r.status} />}
                  {r.badge && <Chip tone={r.tone}>{r.badge}</Chip>}
                </span>
                {r.subtitle && <span className="truncate text-[13px] text-ink-soft">{r.subtitle}</span>}
                {r.meta && <span className="line-clamp-2 text-[12px] text-ink-muted">{r.meta}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {search && (
        <form
          role="search"
          data-testid="assistant-guide-search"
          onSubmit={(e) => {
            e.preventDefault();
            const t = q.trim();
            if (!t) return;
            onPick(
              search.target === 'load'
                ? { kind: 'cSearch', q: t }
                : search.target === 'shipment'
                  ? { kind: 'search', q: t }
                  : { kind: 'carrierList', q: t },
              t,
            );
            setQ('');
          }}
          className="flex gap-2"
        >
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={search.placeholder}
            aria-label={search.placeholder}
            disabled={disabled}
            className="h-10 min-w-0 flex-1 rounded-btn border border-line-strong bg-white px-3 text-[14px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
          />
          <button type="submit" disabled={disabled || !q.trim()} className={LINK_CLASS}>
            Search
          </button>
        </form>
      )}

      {block.options && block.options.length > 0 && (
        <div role="group" aria-label="Choose one" className="flex flex-wrap gap-2">
          {block.options.map((o) => (
            <button
              key={o.label}
              type="button"
              disabled={disabled}
              onClick={() => pick(o)}
              data-testid="assistant-guide-option"
              className={`${CHIP_CLASS} inline-flex items-center gap-2`}
            >
              {o.label}
              {o.hint !== undefined && (
                <span className="rounded-full bg-brand-tint px-2 py-0.5 text-[12px] font-semibold text-brand-dark">
                  {o.hint}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {((block.links?.length ?? 0) > 0 || (block.nav?.length ?? 0) > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          {block.links?.map((l) => {
            const href = safeHref(l.href);
            return href ? (
              <Link
                key={l.href}
                href={href}
                onClick={onNavigate}
                data-testid="assistant-guide-link"
                className={l.primary ? PRIMARY_LINK_CLASS : LINK_CLASS}
              >
                {l.label}
                <span aria-hidden="true">→</span>
              </Link>
            ) : null;
          })}
          {block.nav?.map((o) => (
            <button
              key={o.label}
              type="button"
              disabled={disabled}
              onClick={() => pick(o)}
              data-testid="assistant-guide-nav"
              className={NAV_CLASS}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
