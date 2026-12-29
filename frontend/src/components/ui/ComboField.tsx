'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CONTROL_HEIGHT, FieldShell, inputClass } from './Field';
import { Icon } from './Icon';

export interface ComboOption {
  value: string;
  label: string;
  /** Muted second line, also searched; read as the option's description. */
  hint?: string;
  disabled?: boolean;
}

export interface ComboFieldProps {
  label: string;
  value: string;
  onChange: (value: string, option?: ComboOption) => void;
  options: ComboOption[];
  placeholder?: string;
  help?: ReactNode;
  error?: string;
  required?: boolean;
  optional?: boolean;
  disabled?: boolean;
  id?: string;
  /** Adds a hidden input with the chosen value. */
  name?: string;
  /** e.g. { label: '+ New location', onClick: openDrawer }: last entry of the list. */
  footerAction?: { label: string; onClick: () => void };
  'data-testid'?: string;
}

/**
 * Searchable single select (WAI-ARIA combobox with a listbox): type to filter, arrows and Enter to pick, Esc to close.
 * Tests: open the input (click or type), then click getByRole('option', { name: label }).
 */
export function ComboField({
  label,
  value,
  onChange,
  options,
  placeholder = 'Search or choose',
  help,
  error,
  required,
  optional,
  disabled,
  id,
  name,
  footerAction,
  'data-testid': testId,
}: ComboFieldProps) {
  const autoId = useId();
  const fid = id ?? autoId;
  const listId = `${fid}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const selected = options.find((o) => o.value === value);
  const q = (query ?? '').trim().toLowerCase();
  const shown = q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q)) : options;
  const count = shown.length + (footerAction ? 1 : 0);
  const at = Math.min(active, Math.max(0, count - 1));

  useEffect(() => {
    if (open) list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, at]);

  const show = () => {
    if (disabled || open) return;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setQuery(null);
  };
  const pick = (i: number) => {
    const o = shown[i];
    if (!o) {
      if (footerAction && i === shown.length) {
        close();
        footerAction.onClick();
      }
      return;
    }
    if (o.disabled) return;
    close();
    onChange(o.value, o);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show();
      if (count) setActive((at + (e.key === 'ArrowDown' ? 1 : count - 1)) % count);
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      pick(at);
    } else if (e.key === 'Escape' && open) {
      // Only closes the list, not the drawer around it.
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  const describedBy = error ? `${fid}-err` : help ? `${fid}-help` : undefined;

  return (
    <FieldShell label={label} required={required} optional={optional} help={help} error={error} id={fid}>
      <div
        className="relative"
        onBlur={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          if (query === '' && value) onChange('');
          close();
        }}
      >
        <input
          ref={input}
          id={fid}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && count ? `${listId}-${at}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-required={required || undefined}
          aria-describedby={describedBy}
          data-testid={testId}
          data-value={value}
          autoComplete="off"
          disabled={disabled}
          value={query ?? selected?.label ?? ''}
          placeholder={placeholder}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onClick={show}
          onKeyDown={onKeyDown}
          className={`${inputClass(error)} ${CONTROL_HEIGHT} truncate pr-8`}
        />
        <Icon name="chevron" size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
        {name && <input type="hidden" name={name} value={value} />}
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label={`${label} options`}
          hidden={!open}
          onMouseDown={(e) => e.preventDefault()}
          className="absolute left-0 right-0 top-full z-40 mt-1 max-h-64 overflow-y-auto rounded-card border border-line bg-surface p-1 shadow-float"
        >
          {open && (
            <>
              {shown.map((o, i) => (
                <li
                  key={o.value}
                  id={`${listId}-${i}`}
                  data-i={i}
                  data-value={o.value}
                  role="option"
                  aria-label={o.label}
                  aria-describedby={o.hint ? `${listId}-${i}-hint` : undefined}
                  aria-selected={o.value === value}
                  aria-disabled={o.disabled || undefined}
                  onClick={() => pick(i)}
                  onMouseMove={() => setActive(i)}
                  className={`flex min-h-[32px] items-center gap-2 rounded-md px-2 py-1 text-sm touch:min-h-[44px] ${i === at ? 'bg-hover' : ''} ${o.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{o.label}</span>
                    {o.hint && (
                      <span id={`${listId}-${i}-hint`} className="block text-xs text-ink-muted">
                        {o.hint}
                      </span>
                    )}
                  </span>
                  {o.value === value && <Icon name="check" size={15} className="text-brand" />}
                </li>
              ))}
              {!shown.length && (
                <li role="presentation" className="px-2 py-2 text-sm text-ink-muted">
                  No matches.
                </li>
              )}
              {footerAction && (
                <li
                  id={`${listId}-${shown.length}`}
                  data-i={shown.length}
                  role="option"
                  aria-selected={false}
                  onClick={() => pick(shown.length)}
                  onMouseMove={() => setActive(shown.length)}
                  className={`mt-1 flex min-h-[32px] cursor-pointer items-center border-t border-line-faint px-2 text-sm font-semibold text-brand-dark touch:min-h-[44px] ${at === shown.length ? 'bg-hover' : ''}`}
                >
                  {footerAction.label}
                </li>
              )}
            </>
          )}
        </ul>
      </div>
    </FieldShell>
  );
}
