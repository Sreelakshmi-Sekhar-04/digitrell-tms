'use client';

import { useId, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { BTN_PRIMARY_CLASS, INPUT_CLASS, TEXT } from '@/constants/assistant.styles';
import { INDIAN_STATES } from '@/constants/master.constants';
import { PLACE_SEP } from '@/utils/assistant-talk/chips';
import type { GuideBlock, GuideIntent } from '@/types/assistant.types';

type OnPick = (intent: GuideIntent, said: string) => void;

const INPUT = `${INPUT_CLASS} min-w-0 [@media(pointer:coarse)]:!h-11`;

const FIELDS = [
  { key: 'name', label: 'Name', placeholder: 'Short name, like Ambattur DC', max: 60, missing: 'Enter the name.' },
  { key: 'consigneeName', label: 'Company', placeholder: 'Company or consignee there', max: 100, missing: 'Enter the company or consignee.' },
  { key: 'line1', label: 'Street', placeholder: 'Street address', max: 200, missing: 'Enter the street.' },
  { key: 'city', label: 'City', placeholder: 'City', max: 60, missing: 'Enter the city.' },
  { key: 'state', label: 'State', placeholder: 'Choose the state', max: 60, missing: 'Choose the state.' },
  { key: 'pincode', label: 'PIN code', placeholder: '6 digits', max: 7, missing: 'Enter the PIN code.' },
] as const;

/** "Add as a new address": what the Locations page needs too, saved with the same API. The server's words show beside the fields. */
export function AddressForm({ form, onPick, disabled }: { form: NonNullable<GuideBlock['newAddress']>; onPick: OnPick; disabled?: boolean }) {
  const uid = useId();
  const [v, setV] = useState({ name: form.name, consigneeName: '', line1: '', city: '', state: '', pincode: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState('');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    const local: Record<string, string> = {};
    for (const f of FIELDS) if (!v[f.key].trim()) local[f.key] = f.missing;
    setErrors(local);
    setGeneral('');
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const body = { name: v.name.trim(), consigneeName: v.consigneeName.trim(), line1: v.line1.trim(), city: v.city.trim(), state: v.state, pincode: v.pincode.trim(), kind: form.key === 'pickup' ? 'PICKUP' : 'DROP' };
      await api('/addresses', { method: 'POST', json: body });
      onPick({ kind: 'act', talk: form.talk, act: 'placeAdded', arg: [form.key, body.name, body.city].join(PLACE_SEP) }, `${body.name}, ${body.city}`);
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.body.fields ?? {});
        if (!e.body.fields || Object.keys(e.body.fields).length === 0) setGeneral(e.body.message);
      } else setGeneral("That didn't go through. Please try once more.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      data-testid="assistant-new-address"
      aria-label="New address"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="mt-1.5 flex w-full min-w-0 flex-col gap-1.5 rounded-btn border border-line-strong bg-brand-soft p-2"
    >
      {FIELDS.map((f) => {
        const id = `${uid}-${f.key}`;
        const err = errors[f.key];
        return (
          <div key={f.key} className="flex min-w-0 flex-col gap-0.5">
            <label htmlFor={id} className={`${TEXT.small} font-semibold text-ink-soft`}>
              {f.label}
            </label>
            {f.key === 'state' ? (
              <select
                id={id}
                value={v.state}
                onChange={(e) => setV({ ...v, state: e.target.value })}
                aria-invalid={!!err}
                aria-describedby={err ? `${id}-err` : undefined}
                data-testid="new-address-state"
                disabled={disabled || busy}
                className={INPUT}
              >
                <option value="">{f.placeholder}</option>
                {INDIAN_STATES.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id}
                value={v[f.key]}
                onChange={(e) => setV({ ...v, [f.key]: e.target.value })}
                placeholder={f.placeholder}
                maxLength={f.max}
                inputMode={f.key === 'pincode' ? 'numeric' : undefined}
                autoComplete="off"
                aria-invalid={!!err}
                aria-describedby={err ? `${id}-err` : undefined}
                data-testid={`new-address-${f.key}`}
                disabled={disabled || busy}
                className={INPUT}
              />
            )}
            {err && (
              <p id={`${id}-err`} role="alert" data-testid={`new-address-${f.key}-error`} className={`${TEXT.small} text-tone-danger`}>
                {err}
              </p>
            )}
          </div>
        );
      })}
      {general && (
        <p role="alert" data-testid="new-address-error" className={`${TEXT.small} text-tone-danger`}>
          {general}
        </p>
      )}
      <div>
        <button type="submit" disabled={disabled || busy} data-testid="new-address-save" className={BTN_PRIMARY_CLASS}>
          {busy && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />}
          Save address
        </button>
      </div>
    </form>
  );
}
