'use client';

import Link from 'next/link';
import { Chip, TripStatusChip } from '@/components/ui/Chip';
import { OPTION_HINT_CLASS, OPTION_HINT_SELECTED_CLASS, TEXT, optionClass } from '@/constants/assistant.styles';
import { VISIBLE_CHOICES } from '@/utils/assistant-talk/chips';
import { safeHref } from '@/utils/assistant.utils';
import type { GuideChip } from '@/types/assistant.types';

/** A decorative emoji that fits a choice; the button's name stays the label (the emoji is aria-hidden). */
export const emojiFor = (q: string): string => {
  const t = q.toLowerCase();
  const has = (words: string) => new RegExp('\\b(' + words + ')', 'i').test(t);
  if (/^(change|edit)\b/.test(t)) return '✏️';
  if (has('yes\\b|confirm|go ahead|proceed|accept|approve\\b|done\\b')) return '✅';
  if (has('no\\b|cancel|discard|stop\\b')) return '❌';
  if (has('repeat')) return '🔁';
  if (has('contract')) return '📑';
  if (has('broadcast')) return '📣';
  if (has('book|assign|new shipment|create')) return '🚚';
  if (has('approval|waiting|pending')) return '⏳';
  if (has('award|quote')) return '🏆';
  if (has('on the road|in transit')) return '🛣️';
  if (has('where|latest|track|status')) return '📍';
  if (has('invoice|due\\b|bill|pay')) return '🧾';
  if (has('deliver|pod\\b|upload|document')) return '📄';
  if (has('claim|problem|delay|late\\b|exception')) return '⚠️';
  if (has('menu|back\\b|home')) return '🏠';
  if (has('carriers?\\b|trucks?\\b|drivers?\\b|fleet|vehicle')) return '🚛';
  if (has('show|view|list|more|detail|summar|report')) return '📋';
  return ''; // names, places and values stay plain
};

interface Props {
  chips: GuideChip[];
  onPick: (chip: GuideChip) => void;
  /** Opens More options: the rest of the choices as one list. */
  onMore: () => void;
  /** More options was already opened for this message. */
  expanded?: boolean;
  disabled?: boolean;
  isSelected?: (chip: GuideChip) => boolean;
  /** A choice of an older conversation cannot be used any more. */
  isLive?: (chip: GuideChip) => boolean;
  onNavigate: () => void;
  label?: string;
  /** How many choices show before More options. */
  visible?: number;
}

/**
 * The only chips of the chat: everything a reply offers is one ordered list; the first two show, and anything left is
 * behind one "More options" chip. Records show as compact rows.
 */
export function SuggestionChips({ chips, onPick, onMore, expanded, disabled, isSelected, isLive, onNavigate, label = 'Choices', visible = VISIBLE_CHOICES }: Props) {
  if (chips.length === 0) return null;
  const shown = chips.slice(0, visible);
  const hasMore = chips.length > visible;
  const rows = shown.filter((c) => c.kind === 'record');
  const pills = shown.filter((c) => c.kind !== 'record');

  return (
    <div role="group" aria-label={label} className="mt-1.5 flex flex-col items-start gap-[5px]" data-testid="assistant-chips">
      {rows.map((c, i) => (
        <button
          key={`${c.label}-${i}`}
          type="button"
          disabled={disabled || !c.intent || (isLive && !isLive(c))}
          onClick={() => onPick(c)}
          data-testid="assistant-chip"
          data-value={c.label}
          className="flex w-full min-w-0 flex-col gap-0.5 rounded-btn border border-line bg-white px-3 py-1.5 text-left transition enabled:hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:opacity-70 [@media(pointer:coarse)]:min-h-[44px]"
        >
          <span className="flex w-full min-w-0 items-center justify-between gap-1.5">
            <span className={`truncate ${TEXT.subheading} text-ink`}>{c.label}</span>
            {c.record?.status && <TripStatusChip status={c.record.status} />}
            {c.record?.badge && <Chip tone={c.record.tone}>{c.record.badge}</Chip>}
          </span>
          {c.sub && <span className={`truncate ${TEXT.small} text-ink-soft`}>{c.sub}</span>}
          {c.lines?.map((l) => (
            <span key={l} className={`break-words ${TEXT.small} text-ink-soft`}>
              {l}
            </span>
          ))}
          {c.record?.meta && <span className={`line-clamp-2 ${TEXT.meta} text-ink-muted`}>{c.record.meta}</span>}
        </button>
      ))}
      {(pills.length > 0 || hasMore) && (
        <div className="flex flex-wrap gap-[5px]">
          {pills.map((c, i) => {
            const id = `${c.label}-${i}`; // two choices can read the same (two quotes to award on one shipment)
            const on = !!isSelected?.(c);
            const off = disabled || (isLive ? !isLive(c) : false);
            const href = c.kind === 'link' ? safeHref(c.href) : null;
            const hint = [c.hint, c.suggested ? 'Suggested' : ''].filter(Boolean).join(' · ');
            const inner = (
              <>
                {c.kind !== 'link' && emojiFor(c.label) && <span aria-hidden="true" className="deco" data-icon={emojiFor(c.label)} />}
                <span className="min-w-0 break-words">{c.label}</span>
                {hint && <span className={on ? OPTION_HINT_SELECTED_CLASS : OPTION_HINT_CLASS}>{hint}</span>}
              </>
            );
            if (c.kind === 'link')
              return href ? (
                <Link key={id} href={href} onClick={onNavigate} data-testid="assistant-chip" data-value={c.label} className={optionClass(false)}>
                  {inner}
                  <span aria-hidden="true">→</span>
                </Link>
              ) : null;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                disabled={off || !c.intent}
                onClick={() => onPick(c)}
                data-testid="assistant-chip"
                data-value={c.label}
                title={c.sub}
                className={optionClass(on)}
              >
                {inner}
              </button>
            );
          })}
          {hasMore && !expanded && (
            <button
              type="button"
              onClick={onMore}
              disabled={disabled}
              data-testid="assistant-more"
              aria-expanded={false}
              className={optionClass(false)}
            >
              <span aria-hidden="true" className="deco" data-icon="➕" />
              More options
            </button>
          )}
        </div>
      )}
    </div>
  );
}
