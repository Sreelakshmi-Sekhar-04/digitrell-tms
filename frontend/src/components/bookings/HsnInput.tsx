'use client';

import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { TextField } from '@/components/ui/Field';
import { HSN_LIST, HSN_MAX_SUGGESTIONS, type HsnEntry } from '@/constants/hsn.constants';

interface Props {
  value: string;
  /** Receives the code: digits only, at most 8. */
  onChange: (code: string) => void;
  error?: string;
  /** The cargo line's description; suggests from it when the field is empty and gets focus. */
  hint?: string;
  label?: string;
  disabled?: boolean;
}

const digits = (s: string) => s.replace(/[^\d]/g, '').slice(0, 8);

/** Ranks the list for a typed query: code prefix first, then words that start with it, then any match. */
export function searchHsn(query: string, list: readonly HsnEntry[] = HSN_LIST, max = HSN_MAX_SUGGESTIONS): HsnEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  if (/^\d+$/.test(q)) {
    return list.filter((h) => h.code.startsWith(q)).slice(0, max);
  }
  const tokens = q.split(/\s+/).filter((t) => t.length > 0);
  const scored: { h: HsnEntry; score: number }[] = [];
  for (const h of list) {
    const text = `${h.description} ${h.keywords ?? ''}`.toLowerCase();
    const words = text.split(/[^a-z0-9]+/);
    let score = 0;
    for (const t of tokens) {
      if (words.some((w) => w.startsWith(t))) score += 2;
      else if (text.includes(t)) score += 1;
      else {
        score = 0;
        break;
      }
    }
    if (score > 0) scored.push({ h, score });
  }
  scored.sort((a, b) => b.score - a.score || a.h.code.localeCompare(b.h.code));
  return scored.slice(0, max).map((s) => s.h);
}

/**
 * HSN code entry with search as you type. The shipper can type a product name ("steel", "cement") to see
 * matching codes and pick one, or type the code itself; free entry stays allowed (digits only, up to 8).
 * The value is always digits: product-name text lives only in the box while searching.
 */
export function HsnInput({ value, onChange, error, hint, label = 'HSN code', disabled }: Props) {
  const uid = useId();
  const listId = `${uid}-list`;
  const [query, setQuery] = useState<string | null>(null); // product-name text while searching
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  const shown = query ?? value;
  const results = useMemo(() => searchHsn(query ?? (value || hint || '')), [query, value, hint]);
  const open = focused && !dismissed && results.length > 0;
  const optId = (i: number) => `${uid}-opt-${i}`;

  const pick = (h: HsnEntry) => {
    onChange(h.code);
    setQuery(null);
    setDismissed(true);
  };

  const onType = (raw: string) => {
    setDismissed(false);
    setActive(0);
    if (/[a-z]/i.test(raw)) {
      setQuery(raw); // searching by name; the code is not touched until one is picked
    } else {
      setQuery(null);
      onChange(digits(raw));
    }
  };

  const onKey = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      if (!results.length) return;
      ev.preventDefault();
      setDismissed(false);
      const step = ev.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
    } else if (ev.key === 'Enter' && open) {
      ev.preventDefault();
      pick(results[Math.min(active, results.length - 1)]);
    } else if (ev.key === 'Escape' && open) {
      ev.preventDefault();
      setDismissed(true);
    }
  };

  return (
    <div className="relative">
      <TextField
        label={label}
        value={shown}
        onChange={(ev) => onType(ev.target.value)}
        onKeyDown={onKey}
        onFocus={() => {
          setFocused(true);
          setDismissed(false);
        }}
        onBlur={() => {
          setFocused(false);
          setQuery(null);
        }}
        error={error}
        placeholder="Type a product or 4 to 8 digits"
        autoComplete="off"
        disabled={disabled}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optId(Math.min(active, results.length - 1)) : undefined}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="HSN code suggestions"
          className="absolute left-0 right-0 z-20 mt-1 max-h-72 overflow-auto rounded-btn border border-line-strong bg-surface py-1 shadow-lg"
        >
          {results.map((h, i) => (
            <li
              key={h.code}
              id={optId(i)}
              role="option"
              aria-selected={i === active}
              // mouse-down, not click: it must run before the input blurs and closes the list
              onMouseDown={(ev) => {
                ev.preventDefault();
                pick(h);
              }}
              onMouseEnter={() => setActive(i)}
              className={`min-h-[36px] touch:min-h-[44px] cursor-pointer px-3 py-2 text-sm text-ink ${i === active ? 'bg-canvas' : ''}`}
            >
              <span className="font-semibold">{h.code}</span> · {h.description}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
