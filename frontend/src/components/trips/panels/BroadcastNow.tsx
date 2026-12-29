import { useState } from 'react';
import { tripRequest } from '@/utils/trip.utils';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { TripPanelProps } from '@/types/trip.types';

/** Ask every eligible carrier for a price, with an optional quote window in hours. Shown when the API allows it. */
export function BroadcastNow({ trip, onChanged }: TripPanelProps) {
  const toast = useToast();
  const [hours, setHours] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!trip.canBroadcast) return null;

  const go = async () => {
    setBusy(true);
    setError('');
    const r = await tripRequest(`/trips/${trip.id}/broadcast`, hours ? { hours: Number(hours) } : {});
    setBusy(false);
    if (r.ok) {
      toast({ tone: 'success', title: 'Sent to all eligible carriers.', text: 'They can now send their prices.' });
      onChanged();
    } else setError(r.fields.hours ?? r.message);
  };

  return (
    <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line-faint pt-4">
      <div className="w-56">
        <TextField
          id="broadcast-hours"
          label="Quote window in hours"
          optional
          type="number"
          inputMode="numeric"
          min={1}
          max={72}
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          placeholder="Policy default"
        />
      </div>
      <Button onClick={go} loading={busy}>
        Broadcast now
      </Button>
      {error && (
        <p role="alert" className="w-full text-sm font-semibold text-tone-danger">
          {error}
        </p>
      )}
    </div>
  );
}
