'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { SlotPicker } from '@/components/booking/SlotPicker';
import { CARD_CLASS, INPUT_CLASS, TEXT } from '@/constants/assistant.styles';
import type { BookingStepView } from '@/types/assistant.types';

const SMALL = `${INPUT_CLASS} !h-8 !text-[13px]`;
const LABEL = `mb-0.5 flex items-center gap-1.5 ${TEXT.small} font-semibold text-ink-soft`;

function Suggested({ on, from }: { on: boolean; from?: string | null }) {
  if (!on) return null;
  return (
    <span data-testid="step-suggested" className="rounded-full bg-brand-tint px-1.5 text-[11px] font-semibold text-brand-dark">
      {from ? `From ${from} · editable` : 'Suggested · editable'}
    </span>
  );
}

/**
 * One grouped step of the chat booking, answered in one card: pickup and drop together (searchable), the pickup date
 * and a free slot together, or the goods with packages and total weight. Values from history are filled in and marked;
 * every one can be changed here. Continue checks them with the booking's own rules.
 */
export function BookingStep({ step, disabled }: { step: BookingStepView; disabled?: boolean }) {
  const init = Object.fromEntries(step.fields.flatMap((f) => [[f.key, f.value], [`${f.key}:2`, f.second ?? ''], [`${f.key}:3`, f.third ?? '']]));
  const [v, setV] = useState<Record<string, string>>(init);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string, x: string) => {
    setV((o) => ({ ...o, [k]: x }));
    setError(null);
  };
  const sugg = (k: string) => step.suggested.includes(k) && v[k] === init[k];

  async function send(values: Record<string, string>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const why = await step.submit(values);
    setBusy(false);
    if (why) setError(why);
  }

  const place = (key: string) => {
    const f = step.fields.find((x) => x.key === key)!;
    const id = `step-${key}`;
    return (
      <div>
        <label htmlFor={id} className={LABEL}>
          {key === 'pickup' ? 'Pickup location' : 'Drop location'}
        </label>
        <input
          id={id}
          data-testid={`step-${key}`}
          list={`${id}-list`}
          className={SMALL}
          placeholder={key === 'pickup' ? 'Search or select pickup location' : 'Search or select drop location'}
          value={v[key] ?? ''}
          disabled={disabled || busy}
          onChange={(e) => set(key, e.target.value)}
          autoComplete="off"
        />
        <datalist id={`${id}-list`}>
          {f.options?.map((o) => <option key={o.value} value={o.value} />)}
        </datalist>
      </div>
    );
  };

  const body = () => {
    if (step.key === 'route')
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          {place('pickup')}
          {place('drop')}
        </div>
      );
    if (step.key === 'when')
      return (
        <SlotPicker
          date={step.date!}
          usualTime={step.usualTime}
          load={step.loadSlots!}
          disabled={disabled || busy}
          onPick={(date, time) => void send({ pickupDate: date, reportingAt: `${date}T${time}` })}
        />
      );
    const goods = step.fields.find((f) => f.key === 'material')!;
    const weight = step.fields.find((f) => f.key === 'weight')!;
    return (
      <div className="flex flex-col gap-2">
        {step.presets && step.presets.length > 0 && (
          <div role="group" aria-label="Your usual goods" className="flex flex-wrap gap-1.5">
            {step.presets.map((p) => (
              <button
                key={p.label}
                type="button"
                data-testid="step-preset"
                disabled={disabled || busy}
                className="inline-flex min-h-[30px] items-center rounded-full border border-line-strong bg-white px-2.5 text-[12.5px] hover:border-brand hover:bg-brand-tint [@media(pointer:coarse)]:min-h-[40px]"
                onClick={() =>
                  setV((o) => ({
                    ...o,
                    material: p.values.material ?? o.material!,
                    'material:2': p.values.packageQty ?? o['material:2']!,
                    'material:3': p.values.packageUnit ?? o['material:3']!,
                    weight: p.values.weight ?? o.weight!,
                    'weight:2': p.values.weightUnit ?? o['weight:2']!,
                  }))
                }
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
        <div>
          <label htmlFor="step-material" className={LABEL}>
            Goods description <Suggested on={sugg('material')} from={step.from} />
          </label>
          <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_minmax(0,6.5rem)] gap-1">
            <input id="step-material" data-testid="step-material" list="step-material-list" className={SMALL} value={v.material ?? ''} disabled={disabled || busy} onChange={(e) => set('material', e.target.value)} />
            <datalist id="step-material-list">
              {goods.options?.map((o) => <option key={o.value} value={o.value} />)}
            </datalist>
            <input aria-label="Packages" data-testid="step-qty" type="number" min="1" step="1" inputMode="numeric" className={SMALL} value={v['material:2'] ?? ''} disabled={disabled || busy} onChange={(e) => set('material:2', e.target.value)} />
            <select aria-label="Package unit" data-testid="step-unit" className={SMALL} value={v['material:3'] ?? ''} disabled={disabled || busy} onChange={(e) => set('material:3', e.target.value)}>
              <option value="">Unit</option>
              {goods.unitOptions?.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="step-weight" className={LABEL}>
            Total shipment weight <Suggested on={sugg('weight')} from={step.from} />
          </label>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,7rem)] gap-1">
            <input id="step-weight" data-testid="step-weight" type="number" min="0" step="any" inputMode="decimal" placeholder="Enter weight" className={SMALL} value={v.weight ?? ''} disabled={disabled || busy} onChange={(e) => set('weight', e.target.value)} />
            <select aria-label="Weight unit" data-testid="step-weight-unit" className={SMALL} value={v['weight:2'] ?? ''} disabled={disabled || busy} onChange={(e) => set('weight:2', e.target.value)}>
              <option value="">kg / tonnes</option>
              {weight.unitOptions?.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        </div>
      </div>
    );
  };

  const values = (): Record<string, string> =>
    step.key === 'route'
      ? { pickup: v.pickup ?? '', drop: v.drop ?? '' }
      : { material: v.material ?? '', packageQty: v['material:2'] ?? '', packageUnit: v['material:3'] ?? '', weight: v.weight ?? '', weightUnit: v['weight:2'] ?? '' };

  return (
    <section data-testid="booking-step" data-step={step.key} aria-label={step.key === 'route' ? 'Pickup and drop' : step.key === 'when' ? 'Pickup date and slot' : 'Shipment details'} className={`mt-1.5 w-full ${CARD_CLASS} px-3 py-2`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (step.key !== 'when') void send(values());
        }}
      >
        {body()}
        {error && (
          <p role="alert" data-testid="step-error" className="mt-1.5 text-[12.5px] text-tone-danger">
            {error}
          </p>
        )}
        {step.key !== 'when' && (
          <div className="mt-2 flex justify-end">
            <Button size="sm" type="submit" data-testid="step-continue" loading={busy} disabled={disabled}>
              Continue
            </Button>
          </div>
        )}
      </form>
    </section>
  );
}
