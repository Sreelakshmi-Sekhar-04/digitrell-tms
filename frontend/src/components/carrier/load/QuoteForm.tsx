'use client';

import { useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { closesText } from '@/utils/carrier.utils';
import { nowIstLocal } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { ChoiceChips } from '@/components/ui/Choice';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { Banner } from '@/components/ui/Banner';
import { Icon } from '@/components/ui/Icon';

const ITEMS = [
  { key: 'toll', label: 'Toll', text: 'Toll' },
  { key: 'load', label: 'Loading and unloading', text: 'Loading/unloading' },
  { key: 'gst', label: 'GST', text: 'GST' },
] as const;
type Inc = Record<(typeof ITEMS)[number]['key'], '' | 'included' | 'extra'>;

/** "Toll included, GST extra" back into chips, so a revised quote starts from what was sent. */
function parseIncludes(s: string | null | undefined): Inc {
  const out: Inc = { toll: '', load: '', gst: '' };
  for (const it of ITEMS) {
    const m = new RegExp(`${it.text} (included|extra)`).exec(s ?? '');
    if (m) out[it.key] = m[1] as 'included' | 'extra';
  }
  return out;
}
const joinIncludes = (v: Inc) =>
  ITEMS.filter((it) => v[it.key])
    .map((it) => `${it.text} ${v[it.key]}`)
    .join(', ');

/** ISO instant to the value a datetime-local input wants (browser time). */
const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

/** Minutes left to the deadline, refreshed every 30 s. Not a live region: no announcement on each tick. */
function useMinutesLeft(deadline: string | null) {
  const calc = () => (deadline ? Math.max(0, Math.ceil((new Date(deadline).getTime() - Date.now()) / 60000)) : null);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    const id = setInterval(() => setLeft(calc()), 30000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline]);
  return left;
}

/** Broadcast quote request, carrier without a contract rate: enter the rate and terms. Also revises a sent quote. */
export function QuoteForm({ load, onDone }: { load: LoadDetail; onDone: () => void }) {
  const toast = useToast();
  const o = load.offer!;
  const mine = o.myQuote;
  const left = useMinutesLeft(o.respondBy);
  const closed = left === 0;
  const [amount, setAmount] = useState(mine?.amount != null ? String(mine.amount) : '');
  const [inc, setInc] = useState<Inc>(parseIncludes(mine?.includes));
  const [truck, setTruck] = useState(mine?.truckTypeOffered ?? load.truckType ?? '');
  const [pickup, setPickup] = useState(toLocalInput(mine?.canPickupAt));
  const [validUntil, setValidUntil] = useState(toLocalInput(mine?.validUntil));
  const [days, setDays] = useState(mine?.transitDays != null ? String(mine.transitDays) : '');
  const [note, setNote] = useState(mine?.note ?? '');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  // The optional terms start closed; a value already sent or a server error opens them.
  const [more, setMore] = useState(!!(mine?.canPickupAt || mine?.validUntil || mine?.transitDays != null || mine?.note));
  const hasTermError = !!(fields.canPickupAt || fields.validUntil || fields.transitDays || fields.note);
  const showMore = more || hasTermError;
  const { truckTypes, truckLabel } = useVehicleTypes();
  const trucks = Array.from(new Set([...(load.truckType ? [load.truckType] : []), ...truckTypes.map((t) => t.name)]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setFormError('');
    try {
      await api(`/carrier/loads/${load.id}/quote`, {
        method: 'POST',
        json: {
          amount,
          includes: joinIncludes(inc) || undefined,
          truckTypeOffered: truck || undefined,
          canPickupAt: pickup ? new Date(pickup).toISOString() : undefined,
          validUntil: validUntil ? new Date(validUntil).toISOString() : undefined,
          transitDays: days || undefined,
          note: note || undefined,
        },
      });
      toast({ tone: 'success', title: mine ? 'Quote updated.' : 'Quote sent.', text: 'The shipper will compare quotes and award.' });
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.body.code === 'OFFER_CLOSED') {
        setFormError('The quote window has closed. Your quote was not sent.');
        onDone();
      } else {
        const f = formErrors(err);
        setFields(f.fields);
        setFormError(f.message);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <p className="text-sm text-ink-muted">
        {closed ? 'The quote window has closed.' : `Send your quote by ${closesText(o.respondBy, left)}.`}{' '}
        {mine && 'You can change your quote until then.'}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          className="min-h-[48px] !text-xl font-semibold tabular"
          label="Your rate (₹, whole shipment)"
          required
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={fields.amount}
          placeholder="e.g. 46000"
          disabled={closed}
        />
        <SelectField
          label="Truck type offered"
          optional
          value={truck}
          onChange={(e) => setTruck(e.target.value)}
          error={fields.truckTypeOffered}
          disabled={closed}
        >
          {trucks.map((t) => (
            <option key={t} value={t}>
              {truckLabel(t)}
              {t === load.truckType ? ' (requested)' : ''}
            </option>
          ))}
        </SelectField>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink-soft">
          What your rate includes <span className="font-normal text-ink-muted">(optional)</span>
        </legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {ITEMS.map((it) => (
            <ChoiceChips
              key={it.key}
              label={it.label}
              value={inc[it.key]}
              onChange={(v) => setInc({ ...inc, [it.key]: v as Inc['toll'] })}
              options={[
                { value: 'included', label: 'Included', disabled: closed },
                { value: 'extra', label: 'Extra', disabled: closed },
              ]}
            />
          ))}
        </div>
        {fields.includes && (
          <p role="alert" className="mt-1 text-xs font-medium text-tone-danger">
            {fields.includes}
          </p>
        )}
      </fieldset>
      <Button variant="ghost" size="sm" className="-ml-2" aria-expanded={showMore} onClick={() => setMore(!showMore)}>
        <Icon name={showMore ? 'chevron-up' : 'chevron'} size={14} />
        More terms (optional)
      </Button>
      {showMore && (
        <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <TextField
          type="datetime-local"
          label="Can pick up at"
          optional
          min={nowIstLocal()}
          value={pickup}
          onChange={(e) => setPickup(e.target.value)}
          error={fields.canPickupAt}
          disabled={closed}
        />
        <TextField
          type="datetime-local"
          label="Quote valid until"
          optional
          min={nowIstLocal()}
          value={validUntil}
          onChange={(e) => setValidUntil(e.target.value)}
          error={fields.validUntil}
          disabled={closed}
        />
        <TextField
          label="Transit days"
          optional
          inputMode="numeric"
          value={days}
          onChange={(e) => setDays(e.target.value)}
          error={fields.transitDays}
          disabled={closed}
        />
      </div>
      <TextField
        label="Note to the shipper"
        optional
        maxLength={300}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        error={fields.note}
        disabled={closed}
      />
        </div>
      )}
      {formError && <Banner tone="danger">{formError}</Banner>}
      <Button type="submit" loading={busy} disabled={closed}>
        {mine ? 'Update quote' : 'Send quote'}
      </Button>
    </form>
  );
}
