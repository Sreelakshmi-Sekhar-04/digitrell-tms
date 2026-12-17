import { useState } from 'react';

/** Pill used by form options. Selected options use their own class list in AssistantForm, never both. */
export const CHIP_CLASS =
  'min-h-[44px] rounded-btn border border-line-strong bg-white px-3 py-1.5 text-left text-[13px] font-semibold leading-snug text-brand-dark hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60 lg:min-h-[36px]';

/** Buttons under a message: white, thin border, teal bold text, as wide as the text (wrapping when long). */
const PILL =
  'inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-btn border border-line-strong bg-white px-3 py-1.5 text-left text-[13px] font-semibold leading-snug text-brand-dark hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60 lg:min-h-[36px]';
/** The one main button of a group: solid teal. */
const PILL_PRIMARY =
  'inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-btn border border-brand bg-brand px-3 py-1.5 text-left text-[13px] font-semibold leading-snug text-white hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60 lg:min-h-[36px]';

export const pillClass = (primary?: boolean) => (primary ? PILL_PRIMARY : PILL);

interface Props {
  items: string[];
  onPick: (text: string) => void;
  testId: string;
  label?: string;
  disabled?: boolean;
}

/** Reply suggestions under the latest assistant message. */
export function SuggestionChips({ items, onPick, testId, label = 'Suggested replies', disabled }: Props) {
  if (items.length === 0) return null;
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {items.map((q) => (
        <button key={q} type="button" onClick={() => onPick(q)} disabled={disabled} data-testid={testId} className={PILL}>
          <span aria-hidden="true">{emojiFor(q)}</span>
          <span className="min-w-0 break-words">{q}</span>
        </button>
      ))}
    </div>
  );
}

const emojiFor = (q: string) => {
  const t = q.toLowerCase();
  if (/\b(yes|confirm|go ahead|proceed|accept|approve)/.test(t)) return '✅';
  if (/\b(no|cancel|discard)\b/.test(t)) return '❌';
  if (/^(change|edit|use)\b/.test(t)) return '✏️';
  if (/book|assign/.test(t)) return '🚚';
  if (/approval|waiting/.test(t)) return '⏳';
  if (/award|quote/.test(t)) return '🏆';
  if (/road|transit/.test(t)) return '🛣️';
  if (/where|latest|track|status/.test(t)) return '📍';
  if (/invoice|due|bill|pay/.test(t)) return '🧾';
  if (/deliver|pod|upload|document/.test(t)) return '📄';
  if (/claim|problem|delay|late/.test(t)) return '⚠️';
  if (/carrier|truck|driver|fleet/.test(t)) return '🚛';
  if (/show|list|more|detail|summar/.test(t)) return '📋';
  return '💬';
};

/** Starters shown before "More options" is pressed. */
const STARTERS_SHOWN = 2;

/** Empty-chat starter actions, each as wide as its text: the first two, the rest behind "More options". */
export function StarterChips({ items, onPick, testId, label, disabled }: Props) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, STARTERS_SHOWN);
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {shown.map((q) => (
        <button key={q} type="button" onClick={() => onPick(q)} disabled={disabled} data-testid={testId} className={PILL}>
          <span aria-hidden="true">{emojiFor(q)}</span>
          <span className="min-w-0 break-words">{q}</span>
        </button>
      ))}
      {items.length > STARTERS_SHOWN && (
        <button type="button" onClick={() => setExpanded((e) => !e)} aria-expanded={expanded} data-testid={`${testId}-more`} className={PILL}>
          <span aria-hidden="true">{expanded ? '➖' : '➕'}</span>
          {expanded ? 'Fewer options' : 'More options'}
        </button>
      )}
    </div>
  );
}
