import { PartyBlock } from '@/components/trips/PartyBlock';
import { Card } from '@/components/ui/Card';
import { FactList, Fact } from '@/components/ui/FactList';
import { rupees } from '@/utils/format.utils';
import { dateShort, dateTimeIST, timeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';
import { materialLrLine } from '@/utils/booking.utils';
import { consignmentLine } from '@/utils/lr.utils';

export function TripDetailsCard({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-lg font-semibold">Details</h2>
      <FactList columns={2}>
        <Fact label="Pickup" className="col-span-2">{trip.pickup ? <PartyBlock place={trip.pickup} party={trip.pickup.party} /> : '—'}</Fact>
        <Fact label="Delivery" className="col-span-2">{trip.drop ? <PartyBlock place={trip.drop} party={trip.drop.party} /> : '—'}</Fact>
        {trip.reportingAt && (
          <Fact label="Reporting time">
            {dateShort(trip.reportingAt)}, {timeIST(trip.reportingAt)}
          </Fact>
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
          <Fact label="Delivery order">{trip.deliveryOrderNo}</Fact>
        )}
        <Fact label="Carrier">
          {trip.carrier ?? 'Not yet chosen'}
          {trip.amount != null ? ` · ${rupees(trip.amount)}` : ''}
        </Fact>
        {trip.truck && (
          <Fact label="Truck">
            {trip.truck.number} · {trip.truck.driverName}
          </Fact>
        )}
        {trip.reference && (
          <Fact label="Reference">{trip.reference}</Fact>
        )}
        {(trip.materials ?? []).some((m) => materialLrLine(m)) && (
          <Fact label="Invoices" className="col-span-2">
            {(trip.materials ?? []).map((m, i) =>
                materialLrLine(m) ? (
                  <div key={i}>
                    {m.name}: {materialLrLine(m)}
                  </div>
                ) : null,
              )}
          </Fact>
        )}
        {trip.consignment && (
          <Fact label="LR terms" className="col-span-2">{consignmentLine(trip.consignment)}</Fact>
        )}
        {trip.receiverContact && (
          <Fact label="Receiver">{trip.receiverContact}</Fact>
        )}
        {trip.notes && (
          <Fact label="Notes" className="col-span-2">{trip.notes}</Fact>
        )}
      </FactList>
    </Card>
  );
}
