'use client';

import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { PLACES, placeLabel, type Place } from '@/constants/carrier.places';
import { TextField } from '@/components/ui/Field';

const MAX = 8;
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Rank 1 = name or alias starts with the text, 2 = a word of name/alias, 3 = a word of district/state, 0 = no match. */
function rank(p: Place, q: string, tokens: string[]): number {
  const names = [p.name, ...(p.aka ?? [])];
  if (names.some((n) => n.toLowerCase().startsWith(q))) return 1;
  const nameWords = names.flatMap(words);
  const otherWords = [...words(p.district ?? ''), ...words(p.state)];
  const all = [...nameWords, ...otherWords];
  if (!tokens.every((t) => all.some((w) => w.startsWith(t)))) return 0;
  return tokens.every((t) => nameWords.some((w) => w.startsWith(t))) ? 2 : 3;
}

/** Suggestions for the typed text: the trip's own cities first, then the best matches (max 8). */
export function suggestPlaces(text: string, tripCities: string[] = []): string[] {
  const q = text.trim().toLowerCase();
  if (q.length < 2) return [];
  const tokens = words(q);
  if (!tokens.length) return [];
  const out: string[] = [];
  const add = (s: string) => {
    if (!out.includes(s)) out.push(s);
  };
  for (const city of tripCities) {
    const known = PLACES.find((p) => p.name.toLowerCase() === city.toLowerCase());
    const probe: Place = known ?? { name: city, state: '' };
    if (rank(probe, q, tokens)) add(known ? placeLabel(known) : city);
  }
  const ranked: { p: Place; r: number }[] = [];
  for (const p of PLACES) {
    const r = rank(p, q, tokens);
    if (r) ranked.push({ p, r });
  }
  ranked.sort((a, b) => a.r - b.r); // stable: list order within a rank
  for (const { p } of ranked) {
    if (out.length >= MAX) break;
    add(placeLabel(p));
  }
  return out.slice(0, MAX);
}

interface Props {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder?: string;
  /** The trip's pickup and drop cities, shown first when they match. */
  tripCities?: string[];
  required?: boolean;
  optional?: boolean;
  /** Fill only the place name ("Guntur"), not the full "Guntur, Andhra Pradesh" shown in the list. */
  nameOnly?: boolean;
  /** Called with the full suggestion when one is picked (e.g. to fill a city field too). */
  onPick?: (label: string) => void;
}

/** Text field with place suggestions. Free text stays allowed; a suggestion only fills the field. */
export function LocationField({ label, value, onChange, error, placeholder, tripCities, required, optional, nameOnly, onPick }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const options = useMemo(() => suggestPlaces(value, tripCities), [value, tripCities]);
  const show = open && options.length > 0;

  const pick = (s: string) => {
    onChange(nameOnly ? s.split(', ')[0]! : s);
    onPick?.(s);
    setOpen(false);
    setActive(-1);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!options.length) return;
      e.preventDefault();
      if (!show) {
        setOpen(true);
        setActive(e.key === 'ArrowDown' ? 0 : options.length - 1);
        return;
      }
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a + step + options.length) % options.length);
    } else if (e.key === 'Enter' && show && active >= 0) {
      e.preventDefault();
      pick(options[active]);
    } else if (e.key === 'Escape' && show) {
      e.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div className="relative">
      <TextField
        label={label}
        id={id}
        value={value}
        error={error}
        placeholder={placeholder}
        required={required}
        optional={optional}
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={show}
        aria-controls={listId}
        aria-activedescendant={show && active >= 0 ? `${id}-opt-${active}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
        }}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Place suggestions"
        hidden={!show}
        className="absolute left-0 right-0 z-20 mt-1 max-h-56 overflow-y-auto rounded-btn border border-line-strong bg-surface py-1 shadow-lg"
      >
        {show &&
          options.map((o, i) => (
            <li
              key={o}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown (not click) so the pick lands before the input blurs
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
              onMouseEnter={() => setActive(i)}
              className={`min-h-[44px] cursor-pointer px-3 py-2.5 text-sm text-ink ${i === active ? 'bg-brand-tint' : ''}`}
            >
              {o}
            </li>
          ))}
      </ul>
    </div>
  );
}
