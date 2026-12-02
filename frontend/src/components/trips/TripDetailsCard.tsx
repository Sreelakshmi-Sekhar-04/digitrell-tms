import { Card } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { dateShort, timeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';

export function TripDetailsCard({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-semibold">Details</h2>
      <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-ink-muted">Pickup</dt>
        <dd>{trip.pickup ? `${trip.pickup.name}, ${trip.pickup.line1}, ${trip.pickup.city}` : '—'}</dd>
        <dt className="text-ink-muted">Drop</dt>
        <dd>{trip.drop ? `${trip.drop.name}, ${trip.drop.line1}, ${trip.drop.city}` : '—'}</dd>
        {trip.reportingAt && (
          <>
            <dt className="text-ink-muted">Reporting time</dt>
            <dd>
              {dateShort(trip.reportingAt)}, {timeIST(trip.reportingAt)}
            </dd>
          </>
        )}
        {trip.deliveryOrderNo && (
          <>
            <dt className="text-ink-muted">Delivery order</dt>
            <dd>{trip.deliveryOrderNo}</dd>
          </>
        )}
        <dt className="text-ink-muted">Carrier</dt>
        <dd>
          {trip.carrier ?? 'Not yet chosen'}
          {trip.amount != null ? ` · ${rupees(trip.amount)}` : ''}
        </dd>
        {trip.truck && (
          <>
            <dt className="text-ink-muted">Truck</dt>
            <dd>
              {trip.truck.number} · {trip.truck.driverName}
            </dd>
          </>
        )}
        {trip.reference && (
          <>
            <dt className="text-ink-muted">Reference</dt>
            <dd>{trip.reference}</dd>
          </>
        )}
        {trip.receiverContact && (
          <>
            <dt className="text-ink-muted">Receiver</dt>
            <dd>{trip.receiverContact}</dd>
          </>
        )}
        {trip.notes && (
          <>
            <dt className="text-ink-muted">Notes</dt>
            <dd>{trip.notes}</dd>
          </>
        )}
      </dl>
    </Card>
  );
}
