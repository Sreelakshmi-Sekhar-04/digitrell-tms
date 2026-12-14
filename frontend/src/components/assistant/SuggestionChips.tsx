/** Pill used by form options. Selected options use their own class list in AssistantForm, never both. */
export const CHIP_CLASS =
  'min-h-[44px] rounded-full border border-line-strong bg-white px-4 py-2 text-left text-[14px] font-medium text-ink hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60';

/** Quick replies under a reply: lighter and smaller than form options so they do not compete with a card or form. */
const QUICK_CLASS =
  'min-h-[36px] rounded-full border border-line bg-canvas px-3 py-1.5 text-left text-[13px] text-ink-soft hover:border-brand hover:bg-brand-tint hover:text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60';

interface Props {
  items: string[];
  onPick: (text: string) => void;
  testId: string;
  label?: string;
  disabled?: boolean;
}

export function SuggestionChips({ items, onPick, testId, label = 'Suggested replies', disabled }: Props) {
  if (items.length === 0) return null;
  return (
    <div role="group" aria-label={label} className="mt-2 flex flex-wrap gap-1.5">
      {items.map((q) => (
        <button key={q} type="button" onClick={() => onPick(q)} disabled={disabled} data-testid={testId} className={QUICK_CLASS}>
          {q}
        </button>
      ))}
    </div>
  );
}

const ICONS: Record<string, string> = {
  truck: 'M3 6h11v9H3zM14 9h4l3 3v3h-7M7 18.5a1.5 1.5 0 1 0 0-.01M17 18.5a1.5 1.5 0 1 0 0-.01',
  check: 'M5 12l5 5 9-10',
  award: 'M12 3l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z',
  road: 'M8 3L5 21M16 3l3 18M12 4v3M12 11v3M12 18v3',
  pin: 'M12 21s7-6 7-11a7 7 0 1 0-14 0c0 5 7 11 7 11zM12 12a2.5 2.5 0 1 0 0-.01',
  invoice: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  doc: 'M7 3h7l4 4v14H7zM14 3v4h4M10 13h5M10 17h5',
  alert: 'M12 3l9 16H3zM12 10v4M12 17v.01',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5.5M18 20a6 6 0 0 0-3-5.2',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  chart: 'M4 20h16M7 16v-5M12 16V7M17 16v-8',
  ask: 'M12 17v.01M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
};

const iconFor = (q: string) => {
  const t = q.toLowerCase();
  if (/exception/.test(t)) return ICONS.alert!;
  if (/carrier/.test(t)) return ICONS.people!;
  if (/manage/.test(t)) return ICONS.doc!;
  if (/^view shipments/.test(t)) return ICONS.list!;
  if (/book|assign/.test(t)) return ICONS.truck!;
  if (/approval|waiting/.test(t)) return ICONS.check!;
  if (/award|quote/.test(t)) return ICONS.award!;
  if (/road|transit/.test(t)) return ICONS.road!;
  if (/where|latest|track/.test(t)) return ICONS.pin!;
  if (/invoice|due|billing|payment/.test(t)) return ICONS.invoice!;
  if (/status/.test(t)) return ICONS.road!;
  if (/fleet/.test(t)) return ICONS.truck!;
  if (/performance/.test(t)) return ICONS.chart!;
  if (/deliver|pod|upload/.test(t)) return ICONS.doc!;
  return ICONS.ask!;
};

/** Empty-chat starter actions as a grid of icon cards. */
export function StarterCards({ items, onPick, testId, label, disabled }: Props) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 sm:grid-cols-3">
      {items.map((q) => (
        <button
          key={q}
          type="button"
          onClick={() => onPick(q)}
          disabled={disabled}
          data-testid={testId}
          className="flex min-h-[56px] items-center gap-3 rounded-xl border border-line bg-white px-3.5 py-2.5 text-left text-[14px] font-medium text-ink shadow-sm transition hover:-translate-y-px hover:border-brand hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60"
        >
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-tint text-brand-dark">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={iconFor(q)} />
            </svg>
          </span>
          <span className="min-w-0">{q}</span>
        </button>
      ))}
    </div>
  );
}
