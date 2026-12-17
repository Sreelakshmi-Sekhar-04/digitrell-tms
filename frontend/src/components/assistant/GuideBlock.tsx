'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Chip, TripStatusChip } from '@/components/ui/Chip';
import { safeHref } from '@/utils/assistant.utils';
import { BTN_PRIMARY_CLASS, BTN_SECONDARY_CLASS, CARD_CLASS, CARD_HEAD_CLASS, INPUT_CLASS, OPTION_CLASS, OPTION_HINT_CLASS, TEXT } from '@/constants/assistant.styles';
import type { GuideBlock as Block, GuideIntent, GuideOption } from '@/types/assistant.types';

interface Props {
  block: Block;
  /** Runs a tapped option; `said` is the text for the user's bubble. */
  onPick: (intent: GuideIntent, said: string) => void;
  onNavigate: () => void;
  disabled?: boolean;
  /** With a form under it: 'before' shows the shortcut row, 'after' the page links and navigation. */
  part?: 'before' | 'after' | 'all';
}

const LINK_CLASS = BTN_SECONDARY_CLASS;
const PRIMARY_LINK_CLASS = BTN_PRIMARY_CLASS;

/** The click-first part of an assistant reply: options, records, a summary card, page links and navigation. */
export function GuideBlock({ block, onPick, onNavigate, disabled, part = 'all' }: Props) {
  const [q, setQ] = useState('');
  const pick = (o: GuideOption) => onPick(o.intent, o.label.replace(/^← /, ''));
  const search = block.search;
  const head = part !== 'after';
  const tail = part !== 'before';

  return (
    <div className="mt-2 flex flex-col gap-2" data-testid="assistant-guide">
      {head && block.recent && block.recent.options.length > 0 && (
        <div role="group" aria-label={block.recent.label} data-testid="assistant-guide-recent" className="flex flex-wrap items-center gap-1.5">
          <span className={`${TEXT.small} font-semibold text-ink-muted`}>{block.recent.label}</span>
          {block.recent.options.map((o) => (
            <button key={o.label} type="button" disabled={disabled} onClick={() => pick(o)} data-testid="assistant-guide-option" title={o.label.replace(/^Repeat: /, '')} className={`${OPTION_CLASS} max-w-full`}>
              <span className="sr-only">Repeat: </span>
              <span className="truncate">{o.label.replace(/^Repeat: /, '')}</span>
            </button>
          ))}
        </div>
      )}

      {head && block.detail && (
        <section
          data-testid="assistant-guide-detail"
          aria-label={block.detail.title}
          className={CARD_CLASS}
        >
          <header className={CARD_HEAD_CLASS}>
            <h4 className={`${TEXT.subheading} text-ink`}>{block.detail.title}</h4>
            {block.detail.status && <TripStatusChip status={block.detail.status} />}
            {block.detail.badge && <Chip tone={block.detail.tone}>{block.detail.badge}</Chip>}
          </header>
          <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-0.5 px-3 py-2 text-[13px] leading-snug">
            {block.detail.lines.map((l) => (
              <div key={l.label} className="contents" data-testid="assistant-guide-line">
                <dt className="text-ink-muted">{l.label}</dt>
                <dd className="min-w-0 break-words font-medium text-ink">{l.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {head && block.records && block.records.length > 0 && (
        <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-label="Results">
          {block.records.map((r) => (
            <li key={r.id} className="min-w-0">
              {/* A record with nothing to open (a driver already on a trip) is listed but cannot be picked. */}
              <button
                type="button"
                disabled={disabled || !r.intent}
                onClick={() => r.intent && onPick(r.intent, r.title)}
                data-testid="assistant-guide-record"
                className="flex h-full w-full min-w-0 flex-col gap-0.5 rounded-lg border border-line bg-white px-3 py-1.5 text-left shadow-sm transition enabled:hover:border-brand enabled:hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:opacity-70 [@media(pointer:coarse)]:min-h-[44px]"
              >
                <span className="flex w-full flex-wrap items-center justify-between gap-1.5">
                  <span className={`truncate ${TEXT.subheading} text-ink`}>{r.title}</span>
                  {r.status && <TripStatusChip status={r.status} />}
                  {r.badge && <Chip tone={r.tone}>{r.badge}</Chip>}
                </span>
                {r.subtitle && <span className={`truncate ${TEXT.support} text-ink-soft`}>{r.subtitle}</span>}
                {r.meta && <span className={`line-clamp-2 ${TEXT.small} text-ink-muted`}>{r.meta}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      {head && search && (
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
            className={`${INPUT_CLASS} min-w-0 flex-1`}
          />
          <button type="submit" disabled={disabled || !q.trim()} className={LINK_CLASS}>
            Search
          </button>
        </form>
      )}

      {head && block.options && block.options.length > 0 && (
        <div role="group" aria-label="Choose one" className="flex flex-wrap gap-1.5">
          {block.options.map((o) => (
            <button
              key={o.label}
              type="button"
              disabled={disabled}
              onClick={() => pick(o)}
              data-testid="assistant-guide-option"
              className={OPTION_CLASS}
            >
              {o.label}
              {o.hint !== undefined && (
                <span className={OPTION_HINT_CLASS}>
                  {o.hint}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {tail && ((block.links?.length ?? 0) > 0 || (block.nav?.length ?? 0) > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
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
              className={OPTION_CLASS}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
