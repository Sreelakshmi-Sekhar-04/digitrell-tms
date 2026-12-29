import { PartyBlock } from '@/components/trips/PartyBlock';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { prettyPhone, rupees, tonnes } from '@/utils/format.utils';
import { dateShort, dateTimeIST, timeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { materialLrLine } from '@/utils/booking.utils';
import { consignmentLine } from '@/utils/lr.utils';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';

/** Pickup, drop, date, load and freight facts of a load. */
export function LoadDetailsCard({ load: l }: { load: LoadDetail }) {
  const { truckLabel } = useVehicleTypes();
  const x = l.execution;
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-bold">Details</h2>
      <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-ink-muted">{l.pickup?.party ? 'Consignor' : 'Pickup'}</dt>
        <dd>{l.pickup ? <PartyBlock place={l.pickup} party={l.pickup.party} /> : '—'}</dd>
        <dt className="text-ink-muted">{l.drop?.party ? 'Consignee' : 'Delivery'}</dt>
        <dd>{l.drop ? <PartyBlock place={l.drop} party={l.drop.party} /> : '—'}</dd>
        <dt className="text-ink-muted">Pickup date</dt>
        <dd>{dateShort(l.pickupDate)}</dd>
        {l.reportingAt && (
          <>
            <dt className="text-ink-muted">Reporting time</dt>
            <dd>
              {dateShort(l.reportingAt)}, {timeIST(l.reportingAt)}
            </dd>
          </>
        )}
        {l.expectedDeliveryAt && (
          <>
            <dt className="text-ink-muted">Deliver by</dt>
            <dd>{dateTimeIST(l.expectedDeliveryAt)}</dd>
          </>
        )}
        <dt className="text-ink-muted">Load</dt>
        <dd>
          {tonnes(l.weightTonnes)}
          {l.materials.length === 0 && <> · {l.material}</>}
          {l.materials.map((m, i) => (
            <div key={i} className="text-sm">
              {m.name} – {m.packageQty} {m.packageUnit}
              {m.dimensions && (
                <>
                  {' '}
                  · {m.dimensions.length}×{m.dimensions.width}×{m.dimensions.height} {m.dimensions.unit}
                </>
              )}
            </div>
          ))}
          {l.oversized && (
            <div className="mt-1">
              <Chip tone="action">Oversized / dimension-sensitive</Chip>
            </div>
          )}
        </dd>
        <dt className="text-ink-muted">Truck type</dt>
        <dd>{truckLabel(l.truckType)}</dd>
        {l.bodyType && (
          <>
            <dt className="text-ink-muted">Body type</dt>
            <dd>{l.bodyType}</dd>
          </>
        )}
        {x?.awardedAmount != null && (
          <>
            <dt className="text-ink-muted">Freight</dt>
            <dd className="font-semibold">{rupees(x.awardedAmount)}</dd>
          </>
        )}
        {l.materials.some((m) => materialLrLine(m)) && (
          <>
            <dt className="text-ink-muted">Invoices</dt>
            <dd>
              {l.materials.map((m, i) =>
                materialLrLine(m) ? (
                  <div key={i}>
                    {m.name}: {materialLrLine(m)}
                  </div>
                ) : null,
              )}
            </dd>
          </>
        )}
        {x?.consignment && (
          <>
            <dt className="text-ink-muted">LR terms</dt>
            <dd>{consignmentLine(x?.consignment)}</dd>
          </>
        )}
        {x?.receiverContact && (
          <>
            <dt className="text-ink-muted">Receiver</dt>
            <dd>{prettyPhone(x.receiverContact)}</dd>
          </>
        )}
      </dl>
    </Card>
  );
}
