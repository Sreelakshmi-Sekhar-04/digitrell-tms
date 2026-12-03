import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { prettyPhone } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { openShipperLr } from '@/utils/document.utils';
import { tripEwb, tripLr } from '@/utils/trip.utils';
import type { TripPanelProps } from '@/types/trip.types';

/** Ready for pickup: the shipper can view and print the LR the carrier issued. */
function LrActions({ trip }: TripPanelProps) {
  if (!tripLr(trip)) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2.5">
      <Button variant="secondary" onClick={() => openShipperLr(trip.id)}>
        View / print LR
      </Button>
    </div>
  );
}

export function ReadyPanel({ trip, onChanged }: TripPanelProps) {
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">Truck confirmed · reporting for pickup</h2>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-ink-muted">Truck</dt>
          <dd className="font-semibold">{trip.truck?.number}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Driver</dt>
          <dd className="font-semibold">
            {trip.truck?.driverName} · {prettyPhone(trip.truck?.driverPhone)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">LR</dt>
          <dd className="font-semibold">{tripLr(trip)?.number ?? '—'}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">E-way bill</dt>
          <dd className="font-semibold">{tripEwb(trip)?.number ?? '—'}</dd>
          {tripEwb(trip)?.validUntil && (
            <dd className="text-xs text-ink-muted">Valid to {dateTimeIST(tripEwb(trip)!.validUntil!)}</dd>
          )}
        </div>
      </dl>
      <LrActions trip={trip} onChanged={onChanged} />
      <p className="mt-3 text-sm text-ink-muted">
        Reached pickup and Loaded come in from the carrier; this page updates by itself.
      </p>
    </Card>
  );
}
