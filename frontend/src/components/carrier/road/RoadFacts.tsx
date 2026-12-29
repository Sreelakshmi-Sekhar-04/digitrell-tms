import { prettyPhone } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';

/** Delivery time, reported arrival, last location, truck and driver of a trip on the road. */
export function RoadFacts({ load }: { load: LoadDetail }) {
  const x = load.execution!;
  return (
    <div className="grid grid-cols-2 gap-3 text-sm">
      <div data-testid="road-deliver-by">
        <div className="text-xs text-ink-muted">Deliver by</div>
        <div className="text-lg font-bold">{load.expectedDeliveryAt ? dateTimeIST(load.expectedDeliveryAt) : '—'}</div>
      </div>
      <div data-testid="road-arrival">
        <div className="text-xs text-ink-muted">Reported arrival</div>
        <div className="text-lg font-bold">{x.eta ? dateTimeIST(x.eta) : '—'}</div>
      </div>
      <div>
        <div className="text-xs text-ink-muted">Last update</div>
        <div className="font-semibold">{x.lastLocation ?? 'No location yet'}</div>
        {x.lastUpdateAt && <div className="text-xs text-ink-muted">{dateTimeIST(x.lastUpdateAt)}</div>}
      </div>
      <div>
        <div className="text-xs text-ink-muted">Truck</div>
        <div className="font-semibold">{x.truckNumber ?? '—'}</div>
      </div>
      <div>
        <div className="text-xs text-ink-muted">Driver</div>
        <div className="font-semibold">
          {x.driverName ?? '—'}
          {x.driverPhone ? ` · ${prettyPhone(x.driverPhone)}` : ''}
        </div>
      </div>
    </div>
  );
}
