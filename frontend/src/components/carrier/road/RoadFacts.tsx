import { dateTimeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Fact, FactList } from '@/components/ui/FactList';
import { PhoneLink } from '@/components/carrier/PhoneLink';

/** Delivery time, reported arrival, last location, truck and driver of a trip on the road. */
export function RoadFacts({ load }: { load: LoadDetail }) {
  const x = load.execution!;
  return (
    <FactList columns={2} className="rounded-btn bg-subtle p-3 sm:!grid-cols-4">
      <Fact label="Deliver by" testId="road-deliver-by">
        <span className="text-base font-semibold">{load.expectedDeliveryAt ? dateTimeIST(load.expectedDeliveryAt) : '—'}</span>
      </Fact>
      <Fact label="Reported arrival" testId="road-arrival">
        <span className="text-base font-semibold">{x.eta ? dateTimeIST(x.eta) : '—'}</span>
      </Fact>
      <Fact label="Last update">
        {x.lastLocation ?? 'No location yet'}
        {x.lastUpdateAt && <span className="block text-xs font-normal text-ink-muted">{dateTimeIST(x.lastUpdateAt)}</span>}
      </Fact>
      <Fact label="Truck">{x.truckNumber ?? '—'}</Fact>
      <Fact label="Driver">
        {x.driverName ?? '—'}
        {x.driverPhone && <PhoneLink phone={x.driverPhone} className="block text-xs" />}
      </Fact>
    </FactList>
  );
}
