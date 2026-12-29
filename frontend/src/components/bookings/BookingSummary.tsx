import { Card } from '@/components/ui/Card';
import { Fact, FactList } from '@/components/ui/FactList';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { dateShort } from '@/utils/date.utils';
import type { Address } from '@/types/master.types';
import type { BookingForm } from '@/types/booking.types';

/** What has been chosen so far, beside the form. Nothing until something is. */
export function BookingSummary({ form, pickup, drop }: { form: BookingForm; pickup?: Address; drop?: Address }) {
  const { truckLabel } = useVehicleTypes();
  const rows: [string, string][] = [
    ['Method', form.sourcingMode === 'CONTRACT' ? 'Contract' : form.sourcingMode === 'BROADCAST' ? 'Broadcast' : ''],
    ['Route', pickup || drop ? `${pickup?.city ?? '…'} → ${drop?.city ?? '…'}` : ''],
    ['Truck', form.truckType ? truckLabel(form.truckType) : ''],
    ['Weight', form.weight ? `${form.weight} ${form.weightUnit}` : ''],
    ['Pickup', form.pickupDate && form.truckType ? dateShort(form.pickupDate) : ''],
    ['Reporting', form.reportingAt && form.truckType ? form.reportingAt.slice(11, 16) : ''],
    ['Carriers ticked', form.sourcingMode === 'CONTRACT' && form.carrierIds.length ? String(form.carrierIds.length) : ''],
  ];
  const shown = rows.filter(([, v]) => v);
  if (!shown.length) return null;
  return (
    <Card className="hidden px-4 py-3 lg:block">
      <h2 className="mb-1 text-lg font-semibold">This shipment</h2>
      <FactList>
        {shown.map(([label, value]) => (
          <Fact key={label} label={label}>
            {value}
          </Fact>
        ))}
      </FactList>
    </Card>
  );
}
