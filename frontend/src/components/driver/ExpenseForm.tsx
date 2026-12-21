'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { useDriverForm } from '@/hooks/useDriverUpload';
import { EXPENSE_TYPE_OPTIONS, POD_ACCEPT, POD_TYPES, RECEIPT_MAX_BYTES } from '@/constants/driver.constants';
import { addExpense } from '@/utils/driver.api';

export interface TripChoice {
  id: string;
  label: string;
}

/**
 * Add an expense with a receipt photo (camera first on a phone). It waits for the transporter; only approved
 * expenses count. `tripId` fixes the trip (trip page); `trips` lets the driver pick one (Expenses tab).
 */
export function ExpenseForm({ tripId, trips, onAdded }: { tripId?: string; trips?: TripChoice[]; onAdded: () => void }) {
  const toast = useToast();
  const f = useDriverForm();
  const [trip, setTrip] = useState(tripId ?? trips?.[0]?.id ?? '');
  const [type, setType] = useState('DIESEL');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  const pick = (list: FileList | null) => {
    const x = list?.[0];
    if (!x) return;
    if (!POD_TYPES.includes(x.type)) return setFileError('Use a photo (JPG, PNG, WebP) or a PDF.');
    if (x.size > RECEIPT_MAX_BYTES) return setFileError('That file is over 5 MB. Take a smaller photo.');
    setFileError('');
    setFile(x);
  };

  const save = async () => {
    if (!trip) return f.setMessage('Choose the trip this expense belongs to.');
    if (!file) return setFileError('Take a photo of the receipt.');
    const ok = await f.submit(() => addExpense(trip, { type, amount, note }, file));
    if (!ok) return;
    toast({ tone: 'success', title: 'Expense sent.', text: 'Your transporter will approve it. Only approved expenses count.' });
    setAmount('');
    setNote('');
    setFile(null);
    onAdded();
  };

  return (
    <div className="flex flex-col gap-3" data-testid="expense-form">
      {!tripId && (
        <SelectField label="Trip" value={trip} onChange={(e) => setTrip(e.target.value)} error={f.fields.trip}>
          {trips?.length ? null : <option value="">No trip to add an expense to</option>}
          {trips?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </SelectField>
      )}
      <div className="grid grid-cols-2 gap-3">
        <SelectField label="What for" value={type} onChange={(e) => setType(e.target.value)} error={f.fields.type}>
          {EXPENSE_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <TextField label="Amount (₹)" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={f.fields.amount} placeholder="850" />
      </div>
      <TextField label="Note" optional value={note} onChange={(e) => setNote(e.target.value)} error={f.fields.note} maxLength={200} />
      <div>
        <span className="mb-1.5 block text-[13px] font-semibold text-ink-soft">Receipt photo</span>
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => pick(e.target.files)} data-testid="receipt-camera" tabIndex={-1} />
        <input ref={gallery} type="file" accept={POD_ACCEPT} className="sr-only" onChange={(e) => pick(e.target.files)} data-testid="receipt-file" tabIndex={-1} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => camera.current?.click()}>
            Take photo
          </Button>
          <Button variant="ghost" onClick={() => gallery.current?.click()}>
            Choose a file
          </Button>
        </div>
        {file && <p className="mt-1.5 break-all text-sm text-ink-soft">{file.name}</p>}
        {(fileError || f.fields.receipt) && (
          <p role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
            {fileError || f.fields.receipt}
          </p>
        )}
      </div>
      {f.message && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {f.message}
        </p>
      )}
      <Button loading={f.busy} onClick={save} data-testid="expense-save">
        Send for approval
      </Button>
    </div>
  );
}
