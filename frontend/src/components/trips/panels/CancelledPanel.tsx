import { Banner } from '@/components/ui/Banner';
import { Card } from '@/components/ui/Card';
import { dateTimeIST, timeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';

export function CancelledPanel({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-4">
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
    <Banner tone="action" className="mt-3">
      Delay reported {timeIST(d.at)}: {d.description}. ETA updated.
    </Banner>
  );
}
