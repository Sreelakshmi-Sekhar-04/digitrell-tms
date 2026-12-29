import { useId, type ReactNode } from 'react';
import { Button } from './Button';
import { CONTROL_HEIGHT, inputClass } from './Field';
import { Icon } from './Icon';

/** One row above a table: search, filters, result count, then "Clear filters" once something is on. */
export function Toolbar({
  children,
  count,
  active = false,
  onClear,
  end,
  className = '',
}: {
  children?: ReactNode;
  /** e.g. "12 shipments". */
  count?: ReactNode;
  /** A search or filter is on: shows "Clear filters". */
  active?: boolean;
  onClear?: () => void;
  /** Pushed to the right (export, view switch). */
  end?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center gap-2 px-3 py-2.5 ${className}`}>
      {children}
      {count != null && (
        <span role="status" className="text-xs text-ink-muted">
          {count}
        </span>
      )}
      {active && onClear && (
        <Button size="sm" variant="ghost" onClick={onClear}>
          Clear filters
        </Button>
      )}
      {end && <div className="ml-auto flex flex-wrap items-center gap-2">{end}</div>}
    </div>
  );
}

export function SearchInput({
  label,
  value,
  onChange,
  placeholder,
  className = 'sm:w-64',
}: {
  /** Accessible name. */
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={`relative w-full ${className}`}>
      <Icon name="search" size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${inputClass()} ${CONTROL_HEIGHT} pl-8`}
      />
    </div>
  );
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  defaultValue = '',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  /** The "nothing filtered" value; anything else is highlighted. */
  defaultValue?: string;
}) {
  const id = useId();
  const on = value !== defaultValue;
  return (
    <div className="relative min-w-0 max-w-full">
      <select
        id={id}
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${CONTROL_HEIGHT} max-w-full appearance-none truncate rounded-btn border py-0 pl-2.5 pr-7 text-sm font-medium focus:outline focus:outline-2 focus:outline-brand ${on ? 'border-brand bg-brand-tint text-brand-dark' : 'border-line-strong bg-surface text-ink-soft hover:bg-hover'}`}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevron" size={14} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted" />
    </div>
  );
}
