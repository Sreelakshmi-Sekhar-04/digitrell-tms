import { useState } from 'react';
import { tripRequest } from '@/utils/trip.utils';
import { CANCEL_REASONS } from '@/constants/trip.constants';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { TripPanelProps } from '@/types/trip.types';

export function CancelDialog({
  trip,
  open,
  onClose,
  onChanged,
}: TripPanelProps & { open: boolean; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const r = await tripRequest(`/trips/${trip.id}/cancel`, { reason, note: note || null });
    setBusy(false);
    if (!r.ok) {
      setErrors(Object.keys(r.fields).length ? r.fields : { reason: r.message });
      return;
    }
    toast({ tone: 'success', title: `${trip.number} cancelled.`, text: 'Everyone involved is told.' });
    onClose();
    onChanged();
  };
  return (
    <Dialog
      open={open}
      title={`Cancel ${trip.number}, ${trip.origin} → ${trip.destination}?`}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus>
            Keep shipment
          </Button>
          <Button
            className="!border-transparent !bg-tone-danger !text-white hover:!bg-tone-danger-ink"
            onClick={submit}
            loading={busy}
          >
            Cancel shipment
          </Button>
        </>
      }
    >
      <ul className="list-disc pl-5 text-sm leading-relaxed">
        {trip.cancel.consequences.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <SelectField
        label="Reason"
        required
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
          setErrors({});
        }}
        error={errors.reason}
      >
        <option value="">Choose a reason</option>
        {CANCEL_REASONS.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Note"
        optional={reason !== 'OTHER'}
        required={reason === 'OTHER'}
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
          setErrors({});
        }}
        error={errors.note}
        placeholder="Seen by carriers and in the log"
      />
    </Dialog>
  );
}
