'use client';

import { useState } from 'react';
import { BTN_PRIMARY_CLASS, INPUT_CLASS, TEXT, optionClass } from '@/constants/assistant.styles';
import type { SummaryEdit as Spec } from '@/types/assistant.types';

interface Props {
  spec: Spec;
  onSave: (value: string, second?: string, third?: string) => Promise<string | null>;
  onCancel: () => void;
}

const SMALL_INPUT = `${INPUT_CLASS} !h-8 !text-[13px]`;

/**
 * One value of the booking summary, changed in the card: a list, a date or time picker, or a typed value. Save checks it
 * with the booking's own rules and prepares the summary again; nothing is booked until Confirm.
 */
export function SummaryEdit({ spec, onSave, onCancel }: Props) {
  const [value, setValue] = useState(spec.value);
  const [second, setSecond] = useState(spec.second ?? '');
  const [third, setThird] = useState(spec.third ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `summary-edit-${spec.key}`;
  const ticked = value.split(',').filter(Boolean);

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const why = await onSave(value, second, third);
    setBusy(false);
    if (why) setError(why);
  }

  const input = () => {
    switch (spec.kind) {
      case 'choice':
        return (
          <select id={id} aria-label={spec.label} className={SMALL_INPUT} value={value} onChange={(e) => setValue(e.target.value)}>
            {!spec.options?.some((o) => o.value === value) && <option value={value}>{value || 'Choose…'}</option>}
            {spec.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.hint ? `${o.label} (${o.hint})` : o.label}
              </option>
            ))}
          </select>
        );
      case 'date':
        return <input id={id} aria-label={spec.label} type="date" className={SMALL_INPUT} value={value} min={spec.min} max={spec.max} onChange={(e) => setValue(e.target.value)} />;
      case 'datetime':
        return <input id={id} aria-label={spec.label} type="datetime-local" className={SMALL_INPUT} value={value} min={spec.min} max={spec.max} onChange={(e) => setValue(e.target.value)} />;
      case 'time':
        return <input id={id} aria-label={spec.label} type="time" className={SMALL_INPUT} value={value} onChange={(e) => setValue(e.target.value)} />;
      case 'number':
        return <input id={id} aria-label={spec.label} type="number" min="0" inputMode="decimal" className={SMALL_INPUT} value={value} onChange={(e) => setValue(e.target.value)} />;
      case 'goods':
        return (
          <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_minmax(0,6.5rem)] gap-1">
            <input id={id} aria-label="Material" list={`${id}-list`} className={SMALL_INPUT} value={value} onChange={(e) => setValue(e.target.value)} />
            <datalist id={`${id}-list`}>
              {spec.options?.map((o) => <option key={o.value} value={o.value} />)}
            </datalist>
            <input aria-label="Packages" type="number" min="1" step="1" inputMode="numeric" className={SMALL_INPUT} value={second} onChange={(e) => setSecond(e.target.value)} />
            <select aria-label="Package unit" className={SMALL_INPUT} value={third} onChange={(e) => setThird(e.target.value)}>
              {!spec.unitOptions?.includes(third) && <option value={third}>{third || 'Unit'}</option>}
              {spec.unitOptions?.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        );
      case 'weight':
        return (
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,7rem)] gap-1">
            <input id={id} aria-label="Weight" type="number" min="0" inputMode="decimal" className={SMALL_INPUT} value={value} onChange={(e) => setValue(e.target.value)} />
            <select aria-label="Weight unit" className={SMALL_INPUT} value={second} onChange={(e) => setSecond(e.target.value)}>
              {spec.unitOptions?.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        );
      case 'carriers':
        return (
          <div role="group" aria-label={spec.label} className="flex flex-col gap-0.5">
            {spec.options?.map((o) => (
              <label key={o.value} className="flex min-h-[32px] items-center gap-2 text-[13px] [@media(pointer:coarse)]:min-h-[40px]">
                <input
                  type="checkbox"
                  checked={ticked.includes(o.value)}
                  onChange={(e) => setValue((e.target.checked ? [...ticked, o.value] : ticked.filter((x) => x !== o.value)).join(','))}
                />
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {o.hint && <span className="shrink-0 font-semibold text-brand-dark">{o.hint}</span>}
              </label>
            ))}
          </div>
        );
      default:
        return <input id={id} aria-label={spec.label} className={SMALL_INPUT} value={value} onChange={(e) => setValue(e.target.value)} />;
    }
  };

  return (
    <div
      data-testid="summary-editor"
      data-key={spec.key}
      className="my-1 rounded-btn border border-line-strong bg-brand-soft p-2"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
        if (e.key === 'Enter' && spec.kind !== 'carriers') {
          e.preventDefault();
          void save();
        }
      }}
    >
      <label htmlFor={id} className={`mb-1 block ${TEXT.small} font-semibold text-ink-soft`}>
        {spec.label}
      </label>
      {input()}
      {error && (
        <p role="alert" data-testid="summary-error" className="mt-1 text-[12.5px] text-tone-danger">
          {error}
        </p>
      )}
      <div className="mt-1.5 flex gap-1.5">
        <button type="button" data-testid="summary-save" disabled={busy} onClick={() => void save()} className={BTN_PRIMARY_CLASS}>
          {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />}
          Save
        </button>
        <button type="button" data-testid="summary-cancel" disabled={busy} onClick={onCancel} className={optionClass(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
