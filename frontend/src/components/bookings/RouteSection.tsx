import Link from 'next/link';
import { SelectField, TextField } from '@/components/ui/Field';
import { istDate, nowIstLocal } from '@/utils/date.utils';
import type { BookingForm } from '@/types/booking.types';
import type { Address } from '@/types/master.types';

export interface SectionProps {
  form: BookingForm;
  errors: Record<string, string>;
  set: (k: keyof BookingForm, v: string) => void;
}

/** Pickup, drop, pickup date, reporting time and weight. */
export function RouteSection({
  form,
  errors,
  set,
  pickups,
  drops,
}: SectionProps & { pickups: Address[]; drops: Address[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <SelectField
        label="Pickup"
        required
        value={form.pickupAddressId}
        onChange={(e) => set('pickupAddressId', e.target.value)}
        error={errors.pickupAddressId}
        help={
          <>
            Saved addresses.{' '}
            <Link href="/masters?tab=addresses" className="underline">
              Add one
            </Link>
          </>
        }
      >
        <option value="">Choose pickup</option>
        {pickups.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}, {a.city}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Drop"
        required
        value={form.dropAddressId}
        onChange={(e) => set('dropAddressId', e.target.value)}
        error={errors.dropAddressId}
      >
        <option value="">Choose drop</option>
        {drops.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}, {a.city}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Pickup date"
        required
        type="date"
        min={istDate(0)}
        value={form.pickupDate}
        onChange={(e) => set('pickupDate', e.target.value)}
        error={errors.pickupDate}
      />
      <TextField
        label="Reporting time"
        optional
        type="datetime-local"
        min={nowIstLocal()}
        value={form.reportingAt}
        onChange={(e) => set('reportingAt', e.target.value)}
        error={errors.reportingAt}
        help="When the truck must be at the plant."
      />
      <TextField
        label="Weight (tonnes)"
        required
        inputMode="decimal"
        placeholder="e.g. 14"
        value={form.weightTonnes}
        onChange={(e) => set('weightTonnes', e.target.value.replace(/[^\d.,]/g, ''))}
        error={errors.weightTonnes}
      />
    </div>
  );
}
