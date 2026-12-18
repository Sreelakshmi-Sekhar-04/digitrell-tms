'use client';

import Link from 'next/link';
import { Chip, TripStatusChip } from '@/components/ui/Chip';
import { OPTION_HINT_CLASS, OPTION_HINT_SELECTED_CLASS, TEXT, optionClass } from '@/constants/assistant.styles';
import { VISIBLE_CHOICES } from '@/utils/assistant-talk/chips';
import { safeHref } from '@/utils/assistant.utils';
import type { GuideChip } from '@/types/assistant.types';
import { CHIP_ICON_CLASS, chipIcon } from './chipIcon';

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
}

/**
 * The only chips of the chat: everything a reply offers is one ordered list; the first two show, and anything left is
 * behind one "More options" chip. Records show as compact rows.
 */
export function SuggestionChips({ chips, onPick, onMore, expanded, disabled, isSelected, isLive, onNavigate, label = 'Choices' }: Props) {
  if (chips.length === 0) return null;
  const shown = chips.slice(0, VISIBLE_CHOICES);
  const hasMore = chips.length > VISIBLE_CHOICES;
  const rows = shown.filter((c) => c.kind === 'record');
  const pills = shown.filter((c) => c.kind !== 'record');

  return (
    <div role="group" aria-label={label} className="mt-1.5 flex flex-col items-start gap-1.5" data-testid="assistant-chips">
      {rows.map((c) => (
        <button
          key={c.label}
          type="button"
          disabled={disabled || !c.intent || (isLive && !isLive(c))}
          onClick={() => onPick(c)}
          data-testid="assistant-chip"
          data-value={c.label}
          className="flex w-full min-w-0 flex-col gap-0.5 rounded-xl border border-line bg-white px-3.5 py-2 text-left shadow-[0_1px_2px_rgba(23,33,43,.05)] transition enabled:hover:border-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:opacity-70 [@media(pointer:coarse)]:min-h-[40px]"
        >
          <span className="flex w-full min-w-0 items-center justify-between gap-1.5">
            <span className={`truncate ${TEXT.subheading} text-ink`}>{c.label}</span>
            {c.record?.status && <TripStatusChip status={c.record.status} />}
            {c.record?.badge && <Chip tone={c.record.tone}>{c.record.badge}</Chip>}
          </span>
          {c.sub && <span className={`truncate ${TEXT.small} text-ink-soft`}>{c.sub}</span>}
          {c.record?.meta && <span className={`line-clamp-1 ${TEXT.meta} text-ink-muted`}>{c.record.meta}</span>}
        </button>
      ))}
      {(pills.length > 0 || hasMore) && (
        <div className="flex flex-wrap gap-1.5">
          {pills.map((c) => {
            // The primary action (and a chosen answer) is the filled pill; the rest are outlined.
            const on = !!isSelected?.(c) || !!c.primary;
            const icon = chipIcon(c.label);
            const off = disabled || (isLive ? !isLive(c) : false);
            const href = c.kind === 'link' ? safeHref(c.href) : null;
            const hint = [c.hint, c.suggested ? 'Suggested' : ''].filter(Boolean).join(' · ');
            const inner = (
              <>
                {icon && <span aria-hidden="true" data-icon={icon} className={CHIP_ICON_CLASS} />}
                <span className="min-w-0 truncate">{c.label}</span>
                {hint && <span className={on ? OPTION_HINT_SELECTED_CLASS : OPTION_HINT_CLASS}>{hint}</span>}
              </>
            );
            if (c.kind === 'link')
              return href ? (
                <Link key={c.label} href={href} onClick={onNavigate} data-testid="assistant-chip" data-value={c.label} className={optionClass(!!c.primary)}>
                  {inner}
                  <span aria-hidden="true">→</span>
                </Link>
              ) : null;
            return (
              <button
                key={c.label}
                type="button"
                aria-pressed={!!isSelected?.(c)}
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
              className={`${optionClass(false)} text-brand-dark`}
            >
              <span aria-hidden="true" data-icon="⋯" className={CHIP_ICON_CLASS} />
              More options
            </button>
          )}
        </div>
      )}
    </div>
  );
}
