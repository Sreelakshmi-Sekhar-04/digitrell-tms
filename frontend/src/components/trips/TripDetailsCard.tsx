import { PartyBlock } from '@/components/trips/PartyBlock';
import { Card } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { dateShort, dateTimeIST, timeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';
import { materialLrLine } from '@/utils/booking.utils';
import { consignmentLine } from '@/utils/lr.utils';

export function TripDetailsCard({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-semibold">Details</h2>
      <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-ink-muted">Pickup</dt>
        <dd>{trip.pickup ? <PartyBlock place={trip.pickup} party={trip.pickup.party} /> : '—'}</dd>
        <dt className="text-ink-muted">Delivery</dt>
        <dd>{trip.drop ? <PartyBlock place={trip.drop} party={trip.drop.party} /> : '—'}</dd>
        {trip.reportingAt && (
          <>
            <dt className="text-ink-muted">Reporting time</dt>
            <dd>
              {dateShort(trip.reportingAt)}, {timeIST(trip.reportingAt)}
            </dd>
          </>
        )}
        {trip.expectedDeliveryAt && (
          <>
            <dt className="text-ink-muted">Expected delivery</dt>
            <dd data-testid="expected-delivery">{dateTimeIST(trip.expectedDeliveryAt)}</dd>
          </>
        )}
        {trip.eta && (
          <>
            <dt className="text-ink-muted">Latest arrival reported</dt>
            <dd data-testid="reported-arrival">
              {dateTimeIST(trip.eta)}
              {trip.reasons?.carrier && <span className="block text-ink-muted">{trip.reasons.carrier.text}</span>}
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
        {(trip.materials ?? []).some((m) => materialLrLine(m)) && (
          <>
            <dt className="text-ink-muted">Invoices</dt>
            <dd>
              {(trip.materials ?? []).map((m, i) =>
                materialLrLine(m) ? (
                  <div key={i}>
                    {m.name}: {materialLrLine(m)}
                  </div>
                ) : null,
              )}
            </dd>
          </>
        )}
        {trip.consignment && (
          <>
            <dt className="text-ink-muted">LR terms</dt>
            <dd>{consignmentLine(trip.consignment)}</dd>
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
