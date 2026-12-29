import { PartyBlock } from '@/components/trips/PartyBlock';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { rupees, tonnes } from '@/utils/format.utils';
import { dateShort, dateTimeIST, timeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { materialLrLine } from '@/utils/booking.utils';
import { consignmentLine } from '@/utils/lr.utils';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { FactList, Fact } from '@/components/ui/FactList';
import { PhoneLink } from '@/components/carrier/PhoneLink';

/** Pickup, drop, date, load and freight facts of a load. */
export function LoadDetailsCard({ load: l }: { load: LoadDetail }) {
  const { truckLabel } = useVehicleTypes();
  const x = l.execution;
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-lg font-semibold">Details</h2>
      <FactList columns={2}>
        <Fact label={l.pickup?.party ? 'Consignor' : 'Pickup'} className="col-span-2">{l.pickup ? <PartyBlock place={l.pickup} party={l.pickup.party} /> : '—'}</Fact>
        <Fact label={l.drop?.party ? 'Consignee' : 'Delivery'} className="col-span-2">{l.drop ? <PartyBlock place={l.drop} party={l.drop.party} /> : '—'}</Fact>
        <Fact label="Pickup date">{dateShort(l.pickupDate)}</Fact>
        {l.reportingAt && (
          <Fact label="Reporting time">
            {dateShort(l.reportingAt)}, {timeIST(l.reportingAt)}
          </Fact>
        )}
        {l.expectedDeliveryAt && <Fact label="Deliver by">{dateTimeIST(l.expectedDeliveryAt)}</Fact>}
        <Fact label="Load" className="col-span-2">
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
        </Fact>
        <Fact label="Truck type">{truckLabel(l.truckType)}</Fact>
        {l.bodyType && (
          <Fact label="Body type">{l.bodyType}</Fact>
        )}
        {x?.awardedAmount != null && (
          <Fact label="Freight"><span className="font-semibold">{rupees(x.awardedAmount)}</span></Fact>
        )}
        {l.materials.some((m) => materialLrLine(m)) && (
          <Fact label="Invoices" className="col-span-2">
            {l.materials.map((m, i) =>
              materialLrLine(m) ? (
                <div key={i}>
                  {m.name}: {materialLrLine(m)}
                </div>
              ) : null,
            )}
          </Fact>
        )}
        {x?.consignment && (
          <Fact label="LR terms" className="col-span-2">{consignmentLine(x?.consignment)}</Fact>
        )}
        {x?.receiverContact && (
          <Fact label="Receiver">
            <PhoneLink phone={x.receiverContact} />
          </Fact>
        )}
      </FactList>
    </Card>
  );
}
