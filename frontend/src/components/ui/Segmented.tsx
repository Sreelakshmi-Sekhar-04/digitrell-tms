import { useId } from 'react';

/** Small single choice in one strip (a view or unit switch). Real radios underneath. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full gap-0.5 rounded-btn border border-line bg-hover p-0.5">
      {options.map((o) => (
        <label
          key={o.value}
          className={`relative flex min-h-[30px] cursor-pointer items-center whitespace-nowrap rounded-md px-2.5 text-xs font-semibold focus-within:outline focus-within:outline-2 focus-within:outline-brand touch:min-h-[40px] ${o.value === value ? 'bg-surface text-brand-dark shadow-card' : 'text-ink-muted hover:text-ink'}`}
        >
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}
