'use client';

import { useId, useMemo, useState } from 'react';
import { BTN_PRIMARY_CLASS, INPUT_CLASS, TEXT } from '@/constants/assistant.styles';
import { timePassed } from '@/utils/assistant-schedule.utils';
import { dayLabel, timeLabel } from '@/utils/assistant-talk/parse';
import type { GroupField, GuideGroup, GuideIntent } from '@/types/assistant.types';

interface Props {
  group: GuideGroup;
  onPick: (intent: GuideIntent, said: string) => void;
  disabled?: boolean;
  /** A newer block replaced this one. */
  superseded?: boolean;
}

/** The last part of a place ("Depot, Kochi" is "Kochi"), so a route stays short in the bubble. */
const cityOf = (place: string) => place.split(',').pop()!.trim() || place;

/** What the user's bubble says for the values sent: the trip reads as short phrases (route, when, goods), not nine fragments. */
function sayValues(group: GuideGroup, v: Record<string, string>): string {
  const x = (k: string) => (v[k] ?? '').trim();
  if (group.key === 'trip') {
    const phrases = [
      [x('pickup') && cityOf(x('pickup')), x('drop') && cityOf(x('drop'))].filter(Boolean).join(' to '),
      [x('pickupDate') && dayLabel(x('pickupDate')), x('reportingAt') && timeLabel(x('reportingAt'))].filter(Boolean).join(', '),
      x('material'),
      [x('packageQty'), x('packageUnit')].filter(Boolean).join(' '),
      [x('weight'), x('weightUnit')].filter(Boolean).join(' '),
    ];
    return phrases.filter(Boolean).join(' · ') || 'Done';
  }
  const parts: string[] = [];
  for (const f of group.fields) {
    const y = x(f.key);
    if (!y) continue;
    if (f.kind === 'date') parts.push(dayLabel(y));
    else if (f.kind === 'slot') parts.push(timeLabel(y));
    else if (f.kind === 'select') parts.push(f.options?.find((o) => o.value === y)?.label ?? y);
    else parts.push(y);
  }
  return parts.join(' · ') || 'Done';
}

/**
 * Several answers of one step in one block: every input is editable and already holds what is known. Text inputs
 * suggest saved or recent values in a datalist; the date shows only the slots still ahead on that day.
 */
export function GroupForm({ group, onPick, disabled: off, superseded }: Props) {
  const uid = useId();
  const [sent, setSent] = useState(false);
  // Once sent (or replaced by a newer block) the form is read-only: it cannot be submitted twice or out of order.
  const disabled = off || sent || !!superseded;
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(group.fields.map((f) => [f.key, f.value])));
  const set = (k: string, x: string) => setV((s) => ({ ...s, [k]: x }));

  const slots = (f: GroupField): string[] => {
    const day = f.dateKey ? v[f.dateKey] : '';
    return (f.times ?? []).filter((t) => !day || !timePassed(day, t));
  };
  const ready = useMemo(() => group.fields.every((f) => !f.required || (v[f.key] ?? '').trim() !== '' || (f.kind === 'select' && f.options?.some((o) => o.value === ''))), [group.fields, v]);

  const submit = () => {
    if (disabled || !ready) return;
    setSent(true);
    onPick({ kind: 'act', talk: group.talk, act: 'group', arg: JSON.stringify({ key: group.key, values: v }) }, sayValues(group, v));
  };

  const rows: GroupField[][] = [];
  for (const f of group.fields) {
    const last = rows[rows.length - 1];
    if (f.row && last && last[0]?.row === f.row) last.push(f);
    else rows.push([f]);
  }

  const control = (f: GroupField) => {
    const id = `${uid}-${f.key}`;
    const common = { id, disabled, 'data-testid': f.testid ?? `assistant-field-${f.key}` };
    switch (f.kind) {
      case 'select':
        return (
          <select {...common} value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} className={`${INPUT_CLASS} w-full`}>
            {f.options?.some((o) => o.value === '') ? null : <option value="">{f.placeholder ?? 'Choose'}</option>}
            {(f.options ?? []).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label ?? o.value}
                {o.hint ? ` · ${o.hint}` : ''}
              </option>
            ))}
          </select>
        );
      case 'date':
        return <input {...common} type="date" min={f.min} max={f.max} value={v[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} className={`${INPUT_CLASS} w-full`} />;
      case 'number':
        return <input {...common} type="number" inputMode="decimal" min={0} step={f.key === 'packageQty' ? 1 : 'any'} value={v[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} className={`${INPUT_CLASS} w-full`} />;
      case 'slot': {
        const list = slots(f);
        if (list.length === 0) return <p className={`${TEXT.small} text-ink-muted`}>No time slots left on this day. Pick another date.</p>;
        return (
          <div role="group" aria-label={f.label} className="flex min-w-0 flex-wrap gap-1.5">
            {list.map((t) => (
              <button
                key={t}
                type="button"
                disabled={disabled}
                aria-pressed={v[f.key] === t}
                data-testid="assistant-slot"
                data-value={t}
                onClick={() => set(f.key, t)}
                className={`min-h-[28px] rounded-full border px-3 py-0.5 text-[12.5px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 [@media(pointer:coarse)]:min-h-[36px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ${v[f.key] === t ? 'border-brand-dark bg-brand-dark text-white' : 'border-line-strong bg-white text-ink hover:border-brand hover:bg-brand-tint'}`}
              >
                {timeLabel(t)}
              </button>
            ))}
          </div>
        );
      }
      default: {
        const listId = f.options?.length ? `${id}-list` : undefined;
        return (
          <>
            <input {...common} type="text" list={listId} autoComplete="off" value={v[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} className={`${INPUT_CLASS} w-full`} />
            {listId && (
              <datalist id={listId}>
                {f.options!.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.hint ?? o.label ?? ''}
                  </option>
                ))}
              </datalist>
            )}
          </>
        );
      }
    }
  };

  return (
    <form
      aria-label={disabled ? 'Booking details, already answered' : 'Booking details'}
      aria-disabled={disabled || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      data-testid="assistant-group"
      data-group={group.key}
      className={`mt-1.5 flex w-full min-w-0 max-w-full flex-col gap-2.5 rounded-2xl border border-line bg-white p-3 shadow-[0_1px_2px_rgba(23,33,43,.05)] ${disabled ? 'opacity-70' : ''}`}
    >
      {rows.map((row) => (
        <div key={row[0]!.key} className={row.length > 1 ? 'grid grid-cols-2 gap-2' : ''}>
          {row.map((f) => (
            <label key={f.key} htmlFor={`${uid}-${f.key}`} className="flex min-w-0 flex-col gap-1">
              <span className={`${TEXT.small} font-medium text-ink-soft`}>
                {f.label}
                {f.required ? '' : ' (optional)'}
              </span>
              {control(f)}
            </label>
          ))}
        </div>
      ))}
      <button type="submit" disabled={disabled || !ready} data-testid="assistant-group-ok" className={`${BTN_PRIMARY_CLASS} self-start`}>
        {group.submit}
      </button>
    </form>
  );
}
