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

/** The consignee's own receipt. Separate from the driver's "delivered". */
export function ReceiptForm({ s, onDone }: { s: ConsigneeShipment; onDone: (s: ConsigneeShipment) => void }) {
  const toast = useToast();
  const gid = useId();
  const [outcome, setOutcome] = useState<ReceiptOutcome>('ACCEPTED');
  const [receivedAt, setReceivedAt] = useState(nowIstLocal);
  const [received, setReceived] = useState(String(s.cargo.totalPackages));
  const [short, setShort] = useState('');
  const [damaged, setDamaged] = useState('');
  const [remarks, setRemarks] = useState('');
  const [reason, setReason] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setMessage('');
    const body: Record<string, unknown> = { outcome, receivedAt: istLocalToIso(receivedAt) };
    if (outcome !== 'REJECTED') body.receivedQty = num(received);
    if (outcome === 'ACCEPTED_WITH_DISCREPANCY') {
      body.shortQty = num(short);
      body.damagedQty = num(damaged);
      body.remarks = remarks.trim() || undefined;
    }
    if (outcome === 'REJECTED') body.rejectReason = reason.trim() || undefined;
    try {
      const r = await api<{ shipment: ConsigneeShipment }>(`/consignee/shipments/${s.id}/receipt`, {
        method: 'POST',
        json: body,
      });
      toast({
        tone: 'success',
        title: 'Receipt recorded',
        text: 'Thank you. The shipper can now see your confirmation.',
      });
      onDone(r.shipment);
    } catch (err) {
      const f = formErrors(err);
      setFields(f.fields);
      setMessage(f.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-ink-soft">
        This is your own confirmation of what arrived. It is separate from the driver marking the delivery as done.
      </p>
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
        <TextField
          label="Units received"
          type="number"
          inputMode="numeric"
          min={0}
          value={received}
          onChange={(e) => setReceived(e.target.value)}
          error={fields.receivedQty}
          help={`${s.cargo.totalPackages} units were sent.`}
        />
      )}
      {outcome === 'ACCEPTED_WITH_DISCREPANCY' && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Units short"
              type="number"
              inputMode="numeric"
              min={0}
              value={short}
              onChange={(e) => setShort(e.target.value)}
              error={fields.shortQty}
            />
            <TextField
              label="Units damaged"
              type="number"
              inputMode="numeric"
              min={0}
              value={damaged}
              onChange={(e) => setDamaged(e.target.value)}
              error={fields.damagedQty}
            />
          </div>
          <TextArea label="Remarks" required value={remarks} onChange={setRemarks} error={fields.remarks} />
        </>
      )}
      {outcome === 'REJECTED' && (
        <TextArea
          label="Reason for rejecting"
          required
          value={reason}
          onChange={setReason}
          error={fields.rejectReason}
        />
      )}
      {message && !Object.keys(fields).length && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {message}
        </p>
      )}
      {message && !!Object.keys(fields).length && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          Please fix the highlighted fields.
        </p>
      )}
      <Button type="submit" loading={busy} className="w-full sm:w-auto sm:self-start">
        Submit receipt
      </Button>
    </form>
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
