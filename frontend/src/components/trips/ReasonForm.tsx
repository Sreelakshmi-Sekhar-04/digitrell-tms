'use client';

import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { REASON_NOTE_MAX, SHIPPER_REASON_OPTIONS } from '@/constants/trip-reason.constants';

/** Category and note for a reason the shipper gives on a shipment. Posts to POST /trips/:id/reasons. */
export function ReasonForm({
  tripId,
  number,
  onSaved,
  onCancel,
}: {
  tripId: string;
  number: string;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const toast = useToast();
  const [category, setCategory] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api(`/trips/${tripId}/reasons`, { method: 'POST', json: { category, note: note.trim() || undefined } });
      toast({ tone: 'success', title: `Reason added to ${number}. The carrier is told.` });
      setCategory('');
      setNote('');
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.body.fields ?? {});
        if (!err.body.fields) toast({ tone: 'error', title: err.body.message });
      } else toast({ tone: 'error', title: 'Could not add the reason.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="mt-2 flex flex-col gap-3 rounded-lg bg-brand-soft px-3 py-3">
      <SelectField label="Reason" value={category} onChange={(e) => setCategory(e.target.value)} error={errors.category} required>
        <option value="">Select a reason</option>
        {SHIPPER_REASON_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </SelectField>
      <label className="flex flex-col gap-1 text-[13px]">
        <span className="font-medium">
          Note {category === 'OTHER' ? '(required)' : '(optional)'}
        </span>
        <textarea
          value={note}
          maxLength={REASON_NOTE_MAX}
          rows={2}
          onChange={(e) => setNote(e.target.value)}
          aria-invalid={errors.note ? true : undefined}
          className={`rounded-btn border bg-white px-3 py-2 text-sm ${errors.note ? 'border-[#B91C1C]' : 'border-line-strong'}`}
        />
        <span className={errors.note ? 'text-[12.5px] text-[#B91C1C]' : 'text-[12px] text-ink-muted'}>
          {errors.note ?? `${note.length}/${REASON_NOTE_MAX}`}
        </span>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={busy} disabled={!category}>
          Add reason
        </Button>
        {onCancel && (
          <Button type="button" size="sm" variant="secondary" onClick={onCancel} disabled={busy}>
            Not now
          </Button>
        )}
      </div>
    </form>
  );
}
