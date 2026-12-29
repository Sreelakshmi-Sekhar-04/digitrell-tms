import { Card } from '@/components/ui/Card';
import { prettyPhone } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import type { TripPanelProps } from '@/types/trip.types';

export function TransitPanel({ trip }: TripPanelProps) {
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-lg font-semibold">On the road</h2>
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-xs text-ink-muted">Latest arrival reported</dt>
          <dd className="text-lg font-semibold">{trip.eta ? dateTimeIST(trip.eta) : 'Not shared yet'}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Last update</dt>
          <dd className="font-semibold">{trip.lastLocation ?? 'Loaded'}</dd>
          {trip.lastUpdateAt && <dd className="text-xs text-ink-muted">{dateTimeIST(trip.lastUpdateAt)}</dd>}
        </div>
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
      </dl>
    </Card>
  );
}
