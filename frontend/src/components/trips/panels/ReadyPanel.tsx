import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { prettyPhone } from '@/utils/format.utils';
import { openShipperLr } from '@/utils/document.utils';
import { tripLr } from '@/utils/trip.utils';
import { EwayBillList } from '@/components/trips/panels/EwayBillList';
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
    <Card className="p-4">
      <h2 className="text-lg font-semibold">Truck confirmed · reporting for pickup</h2>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-ink-muted">Truck</dt>
          <dd className="font-semibold">{trip.truck?.number}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Driver</dt>
          <dd className="font-semibold">
            {trip.truck?.driverName} ·{' '}
            <a href={`tel:${trip.truck?.driverPhone ?? ''}`} className="inline-flex items-center text-brand-dark hover:underline touch:min-h-[44px]">
              {prettyPhone(trip.truck?.driverPhone)}
            </a>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">LR</dt>
          <dd className="font-semibold">{tripLr(trip)?.number ?? '—'}</dd>
        </div>
      </dl>
      <div className="mt-3 border-t border-line-faint pt-2">
        <EwayBillList tripId={trip.id} pending="Carrier will add it" />
      </div>
      <LrActions trip={trip} onChanged={onChanged} />
      <p className="mt-3 text-sm text-ink-muted">
        Reached pickup and Loaded come in from the carrier; this page updates by itself.
      </p>
    </Card>
  );
}
