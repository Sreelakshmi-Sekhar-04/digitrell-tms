/** One-tap values under a date or time field (Today, Tomorrow, 09:00...). The field itself stays for any other value. */
export function QuickPicks({
  label,
  items,
  value,
  onPick,
  testId,
}: {
  label: string;
  items: { label: string; value: string }[];
  value: string;
  onPick: (v: string) => void;
  testId: string;
}) {
  return (
    <div role="group" aria-label={label} className="mt-1.5 flex flex-wrap gap-1.5">
      {items.map((i) => {
        const on = i.value === value;
        return (
          <button
            key={i.label}
            type="button"
            aria-pressed={on}
            data-testid={testId}
            onClick={() => onPick(i.value)}
            className={`min-h-[30px] rounded-full px-3 text-xs font-semibold touch:min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${on ? 'border border-brand bg-brand-tint text-brand-dark' : 'border border-line-strong bg-surface text-ink-soft hover:border-brand hover:bg-brand-tint'}`}
          >
            {i.label}
          </button>
        );
      })}
    </div>
  );
}
