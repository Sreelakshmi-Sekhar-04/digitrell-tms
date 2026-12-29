import { useState } from 'react';
import { tripRequest } from '@/utils/trip.utils';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import type { TripPanelProps } from '@/types/trip.types';

/** Give the offered carrier (or, in Contract and Broadcast, every carrier still asked) more time. */
export function ExtendOffer({ trip, onChanged }: TripPanelProps) {
  const toast = useToast();
  const [hours, setHours] = useState('2');
  const [busy, setBusy] = useState(false);
  const open = trip.quotes.filter((q) => q.status === 'REQUESTED').length;
  if (!open) return null;
  const many = trip.sourcingMode != null && open > 1;

  const extend = async () => {
    setBusy(true);
    const r = await tripRequest(`/trips/${trip.id}/extend`, { hours: Number(hours) });
    setBusy(false);
    if (r.ok)
      toast({
        tone: 'success',
        title: `${many ? 'The carriers have' : 'The carrier has'} ${hours} more hour${hours === '1' ? '' : 's'} to answer.`,
      });
    else toast({ tone: 'error', title: r.message });
    onChanged();
  };

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line-faint pt-4">
      <label htmlFor="extend-hours" className="text-sm font-semibold">
        {many ? 'Give the carriers more time' : 'Give the carrier more time'}
      </label>
      <select
        id="extend-hours"
        value={hours}
        onChange={(e) => setHours(e.target.value)}
        className="min-h-[30px] rounded-btn border border-line-strong bg-surface px-2 text-sm touch:min-h-[44px]"
      >
        {['1', '2', '4', '8', '24'].map((h) => (
          <option key={h} value={h}>
            +{h} h
          </option>
        ))}
      </select>
      <Button size="sm" variant="secondary" onClick={extend} loading={busy}>
        Extend response time
      </Button>
    </div>
  );
}
