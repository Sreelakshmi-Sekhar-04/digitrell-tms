'use client';

import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { ERR_BOX } from '@/constants/carrier.constants';
import { fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';

/**
 * Broadcast request, carrier without a contract rate: a counter offer instead of a plain quote. The shipper
 * sees freight + additional charges as this carrier's quote, with the reason, and may award it. Also revises a
 * counter offer already sent.
 */
export function CounterOfferForm({
  load,
  onDone,
  onCancel,
}: {
  load: LoadDetail;
  onDone: () => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const o = load.offer!;
  const sent = o.myQuote?.counter ?? null;
  const [freight, setFreight] = useState(sent?.freight != null ? toRupeeInput(String(sent.freight)) : '');
  const [charges, setCharges] = useState(
    sent?.additionalCharges != null ? toRupeeInput(String(sent.additionalCharges)) : '',
  );
  const [reason, setReason] = useState(sent?.reason ?? '');
  const [remarks, setRemarks] = useState(sent ? (o.myQuote?.note ?? '') : '');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  const total = (fromRupeeInput(freight) ?? 0) + (fromRupeeInput(charges) ?? 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setFormError('');
    try {
      await api(`/carrier/loads/${load.id}/counter`, {
        method: 'POST',
        json: {
          freight: fromRupeeInput(freight) ?? '',
          reason,
          additionalCharges: fromRupeeInput(charges) ?? undefined,
          remarks: remarks || undefined,
        },
      });
      toast({
        tone: 'success',
        title: `${sent ? 'Counter offer updated' : 'Counter offer sent'}: ${rupees(total)}.`,
        text: 'The shipper compares it with the other quotes and awards one carrier.',
      });
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.body.code === 'OFFER_CLOSED') {
        setFormError('This quote request is no longer open to you. Your counter offer was not sent.');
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
    <form onSubmit={submit} noValidate aria-label="Counter offer" className="space-y-4">
      <p className="text-sm text-ink-muted">
        Propose your freight, any additional charges and the reason for your price. The shipper sees it next to the
        other quotes.
      </p>
      {formError && (
        <p role="alert" className={ERR_BOX}>
          {formError}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField
          label="Proposed freight amount (₹)"
          required
          inputMode="numeric"
          value={freight}
          onChange={(e) => setFreight(toRupeeInput(e.target.value))}
          error={fields.freight}
          placeholder="e.g. 48,000"
        />
        <TextField
          label="Additional charges (₹)"
          optional
          inputMode="numeric"
          value={charges}
          onChange={(e) => setCharges(toRupeeInput(e.target.value))}
          error={fields.additionalCharges}
          placeholder="e.g. 2,500"
          help="Loading, toll, detention or similar, on top of the freight."
        />
      </div>
      <TextField
        label="Reason for counter offer"
        required
        maxLength={200}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        error={fields.reason}
        placeholder="e.g. Ghat section on this route, return load unlikely"
      />
      <TextField
        label="Remarks"
        optional
        maxLength={300}
        value={remarks}
        onChange={(e) => setRemarks(e.target.value)}
        error={fields.remarks}
      />
      {total > 0 && (
        <p className="text-sm">
          The shipper sees <span className="tabular font-semibold">{rupees(total)}</span>
          {fromRupeeInput(charges)
            ? ` (${rupees(fromRupeeInput(freight))} freight + ${rupees(fromRupeeInput(charges))} charges)`
            : ''}
          .
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={busy}>
          {sent ? 'Update counter offer' : 'Send counter offer'}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Back
        </Button>
      </div>
    </form>
  );
}
