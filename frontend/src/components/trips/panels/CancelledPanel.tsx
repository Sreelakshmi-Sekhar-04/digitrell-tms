import { Card } from '@/components/ui/Card';
import { dateTimeIST, timeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';

export function CancelledPanel({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">Cancelled</h2>
      <p className="mt-1.5 text-sm text-ink-muted">
        {trip.cancelled ? `${dateTimeIST(trip.cancelled.at)} · ${trip.cancelled.reason}` : ''}
      </p>
    </Card>
  );
}

/** Latest delay notice, shown on the road panel. */
export function DelayNote({ trip }: { trip: TripDetail }) {
  const d = trip.delays[0];
  if (!d) return null;
  return (
    <p className="mt-3 rounded-xl bg-tone-action-bg px-4 py-2.5 text-sm text-[#6B2E08]">
      Delay reported {timeIST(d.at)}: {d.description}. ETA updated.
    </p>
  );
}
