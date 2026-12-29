'use client';

import { useId } from 'react';

interface Option {
  value: string;
  label: string;
  /** Secondary text in a chip, e.g. a capacity. */
  hint?: string;
  help?: string;
  disabled?: boolean;
  title?: string;
}

/** Single choice shown as chips (design: truck type). Real radios underneath for keyboard and screen readers. */
export function ChoiceChips({
  label,
  options,
  value,
  onChange,
  required,
  error,
}: {
  label: string;
  options: Option[];
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  error?: string;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-ink-soft">
        {label}
        {required && (
          <span aria-hidden="true" className="text-attention">
            {' '}
            *
          </span>
        )}
      </legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <label
              key={o.value}
              title={o.title}
              className={`relative flex min-h-[36px] items-center rounded-btn border px-3 text-sm font-medium focus-within:outline focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-brand touch:min-h-[44px] ${on ? 'border-brand bg-brand-tint text-brand-dark shadow-[inset_0_0_0_1px_#0E6B7A]' : 'border-line-strong bg-surface text-ink-soft hover:bg-hover'} ${o.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={on}
                disabled={o.disabled}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              <span>{o.label}</span>
              {o.hint && (
                <span className="ml-1.5 text-xs font-normal opacity-80">
                  <span className="sr-only">, </span>
                  {o.hint}
                </span>
              )}
            </label>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs font-medium text-tone-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Single choice shown as cards with a line of help (design: invite role). */
export function RadioCards({
  label,
  options,
  value,
  onChange,
  required,
  error,
  columns = 1,
}: {
  label: string;
  options: Option[];
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  error?: string;
  /** 2 puts the cards side by side from tablet width. */
  columns?: 1 | 2;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-ink-soft">
        {label}
        {required && (
          <span aria-hidden="true" className="text-attention">
            {' '}
            *
          </span>
        )}
      </legend>
      <div className={`grid gap-2 ${columns === 2 ? 'sm:grid-cols-2' : ''}`}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <label
              key={o.value}
              className={`flex items-start gap-2.5 rounded-btn border px-3 py-2.5 text-sm ${on ? 'border-brand bg-brand-soft shadow-[inset_0_0_0_1px_#0E6B7A]' : 'border-line-strong bg-surface hover:bg-subtle'} ${o.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={on}
                disabled={o.disabled}
                onChange={() => onChange(o.value)}
                className="mt-0.5 h-4 w-4 accent-brand"
              />
              <span>
                <strong className="font-semibold">{o.label}</strong>
                {o.help && <span className="block text-xs text-ink-muted">{o.help}</span>}
              </span>
            </label>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs font-medium text-tone-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Formats a rupee input as the user types (Indian grouping) and returns the plain number string. */
export function toRupeeInput(raw: string) {
  const digits = raw.replace(/[^\d]/g, '').slice(0, 10);
  return digits ? Number(digits).toLocaleString('en-IN') : '';
}
export const fromRupeeInput = (s: string) => (s ? Number(s.replace(/,/g, '')) : null);
