'use client';

import { useId, useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { RECEIPT_CHOICES } from '@/constants/consignee.constants';
import { istLocalToIso, nowIstLocal } from '@/utils/date.utils';
import type { ConsigneeShipment, ReceiptOutcome } from '@/types/consignee.types';

const num = (v: string) => (v.trim() === '' ? undefined : Number(v));

/**
 * The receipt entry shared by the consignee portal and the shipper's "record on behalf" form. It shows what was
 * sent, what arrived and the difference as the numbers are typed. The server copies the shipped quantity again and
 * checks the figures; the shipment itself is never edited.
 */
export function ReceiptEntryForm({
  expected,
  unit,
  endpoint,
  onDone,
  intro,
  doneText,
}: {
  expected: number | null;
  unit: string | null;
  endpoint: string;
  onDone: (res: unknown) => void;
  intro: string;
  doneText: string;
}) {
  const toast = useToast();
  const gid = useId();
  const noun = unit ?? 'units';
  const [outcome, setOutcome] = useState<ReceiptOutcome>('ACCEPTED');
  const [receivedAt, setReceivedAt] = useState(nowIstLocal);
  const [received, setReceived] = useState(expected != null ? String(expected) : '');
  const [short, setShort] = useState('');
  const [damaged, setDamaged] = useState('');
  const [wrong, setWrong] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [receiverContact, setReceiverContact] = useState('');
  const [remarks, setRemarks] = useState('');
  const [reason, setReason] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const full = outcome === 'ACCEPTED';
  const receivedN = full && expected != null ? expected : num(received);
  const difference = expected != null && receivedN != null ? expected - receivedN : null;
  // With the shipped quantity known, short is simply what did not arrive.
  const shortN = expected != null ? Math.max(difference ?? 0, 0) : num(short);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setMessage('');
    const body: Record<string, unknown> = {
      outcome,
      receivedAt: istLocalToIso(receivedAt),
      receiverName: receiverName.trim() || undefined,
      receiverContact: receiverContact.trim() || undefined,
      remarks: remarks.trim() || undefined,
    };
    if (outcome !== 'REJECTED') {
      body.receivedQty = receivedN;
      if (outcome !== 'ACCEPTED') body.shortQty = shortN;
    }
    if (outcome === 'ACCEPTED_WITH_DISCREPANCY') {
      body.damagedQty = num(damaged);
      body.wrongQty = num(wrong);
    }
    if (outcome === 'REJECTED') body.rejectReason = reason.trim() || undefined;
    try {
      const r = await api<unknown>(endpoint, { method: 'POST', json: body });
      toast({ tone: 'success', title: 'Receipt recorded', text: doneText });
      onDone(r);
    } catch (err) {
      const f = formErrors(err);
      setFields(f.fields);
      setMessage(f.message);
    } finally {
      setBusy(false);
    }
  };

  const numField = (label: string, value: string, set: (v: string) => void, key: string, extra: Record<string, unknown> = {}) => (
    <TextField label={label} type="number" inputMode="numeric" min={0} value={value} onChange={(e) => set(e.target.value)} error={fields[key]} {...extra} />
  );

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-ink-soft">{intro}</p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] font-semibold text-ink-soft">What happened at delivery?</legend>
        {RECEIPT_CHOICES.map((c) => (
          <label
            key={c.id}
            className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-card border p-3 ${outcome === c.id ? 'border-brand bg-brand-soft' : 'border-line'}`}
          >
            <input
              type="radio"
              name={`${gid}-outcome`}
              className="mt-1 h-4 w-4 accent-brand"
              checked={outcome === c.id}
              onChange={() => setOutcome(c.id)}
            />
            <span>
              <span className="block text-[15px] font-semibold">{c.label}</span>
              <span className="block text-xs text-ink-muted">{c.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {fields.outcome && (
        <p role="alert" className="text-xs font-semibold text-tone-danger">
          {fields.outcome}
        </p>
      )}
      <TextField
        label="Received at"
        type="datetime-local"
        required
        value={receivedAt}
        max={nowIstLocal()}
        onChange={(e) => setReceivedAt(e.target.value)}
        error={fields.receivedAt}
        help="India time. Cannot be in the future."
      />
      {outcome !== 'REJECTED' && (
        <>
          <div role="group" aria-label="Sent and received" className="grid gap-3 rounded-xl bg-[#F1F4F3] p-3 text-sm sm:grid-cols-3">
            <div>
              <div className="text-xs text-ink-muted">Sent</div>
              <div className="text-lg font-semibold">{expected != null ? `${expected} ${noun}` : 'Not known'}</div>
            </div>
            <div>
              <div className="text-xs text-ink-muted">Received</div>
              <div className="text-lg font-semibold">{receivedN != null ? `${receivedN} ${noun}` : '—'}</div>
            </div>
            <div aria-live="polite">
              <div className="text-xs text-ink-muted">Difference</div>
              <div className={`text-lg font-semibold ${difference ? 'text-tone-danger' : ''}`}>
                {difference == null ? '—' : difference === 0 ? 'None' : difference > 0 ? `${difference} short` : `${-difference} extra`}
              </div>
            </div>
          </div>
          {!full && numField(`${noun[0].toUpperCase()}${noun.slice(1)} received`, received, setReceived, 'receivedQty')}
          {!full && expected == null && numField(`${noun[0].toUpperCase()}${noun.slice(1)} short`, short, setShort, 'shortQty')}
          {fields.shortQty && expected != null && (
            <p role="alert" className="text-xs font-semibold text-tone-danger">
              {fields.shortQty}
            </p>
          )}
        </>
      )}
      {outcome === 'ACCEPTED_WITH_DISCREPANCY' && (
        <div className="grid gap-4 sm:grid-cols-2">
          {numField(`${noun[0].toUpperCase()}${noun.slice(1)} damaged`, damaged, setDamaged, 'damagedQty')}
          {numField('Wrong goods (units)', wrong, setWrong, 'wrongQty')}
        </div>
      )}
      {(outcome === 'ACCEPTED_WITH_DISCREPANCY' || outcome === 'PARTIAL') && (
        <TextArea label="Remarks" required={outcome === 'ACCEPTED_WITH_DISCREPANCY'} value={remarks} onChange={setRemarks} error={fields.remarks} />
      )}
      {outcome === 'REJECTED' && (
        <TextArea label="Reason for rejecting" required value={reason} onChange={setReason} error={fields.rejectReason} />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Received by (name)" optional value={receiverName} onChange={(e) => setReceiverName(e.target.value)} error={fields.receiverName} />
        <TextField label="Receiver phone or email" optional value={receiverContact} onChange={(e) => setReceiverContact(e.target.value)} error={fields.receiverContact} />
      </div>
      {message && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {Object.keys(fields).length ? 'Please fix the highlighted fields.' : message}
        </p>
      )}
      <Button type="submit" loading={busy} className="w-full sm:w-auto sm:self-start">
        Submit receipt
      </Button>
    </form>
  );
}

/** The consignee's own receipt. Separate from the driver's "delivered". */
export function ReceiptForm({ s, onDone }: { s: ConsigneeShipment; onDone: (s: ConsigneeShipment) => void }) {
  const lines = s.cargo.lines;
  const units = new Set(lines.map((l) => l.unit));
  return (
    <ReceiptEntryForm
      expected={s.cargo.totalPackages || null}
      unit={units.size === 1 ? [...units][0] : lines.length ? 'packages' : null}
      endpoint={`/consignee/shipments/${s.id}/receipt`}
      onDone={(r) => onDone((r as { shipment: ConsigneeShipment }).shipment)}
      intro="This is your own confirmation of what arrived. It is separate from the driver marking the delivery as done."
      doneText="Thank you. The shipper can now see your confirmation."
    />
  );
}

function TextArea({
  label,
  value,
  onChange,
  error,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  required?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        className={`w-full rounded-btn border bg-white p-3 text-sm focus:border-brand focus:outline focus:outline-2 focus:outline-offset-1 focus:outline-brand ${error ? 'border-[#B91C1C]' : 'border-line-strong'}`}
      />
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
          {error}
        </p>
      )}
    </div>
  );
}
