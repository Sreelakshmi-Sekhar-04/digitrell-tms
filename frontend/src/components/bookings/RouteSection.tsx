import Link from 'next/link';
import { SelectField, TextField } from '@/components/ui/Field';
import { istDate, nowIstLocal } from '@/utils/date.utils';
import { WEIGHT_PLACEHOLDER, WEIGHT_UNITS } from '@/constants/booking.constants';
import type { BookingForm, WeightUnit } from '@/types/booking.types';
import type { Address } from '@/types/master.types';

export interface SectionProps {
  form: BookingForm;
  errors: Record<string, string>;
  set: <K extends keyof BookingForm>(k: K, v: BookingForm[K]) => void;
  /** Drops the field errors whose key matches (the materials rows are keyed `materials.<row>.<field>`). */
  clearErrors: (match: (key: string) => boolean) => void;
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
        required
        type="datetime-local"
        min={nowIstLocal()}
        value={form.reportingAt}
        onChange={(e) => set('reportingAt', e.target.value)}
        error={errors.reportingAt}
        help="When the truck must be at the plant."
      />
      <TextField
        label="Weight"
        required
        inputMode="decimal"
        placeholder={WEIGHT_PLACEHOLDER[form.weightUnit]}
        value={form.weight}
        onChange={(e) => set('weight', e.target.value.replace(/[^\d.,]/g, ''))}
        error={errors.weight}
        trailing={
          <select
            aria-label="Weight unit"
            value={form.weightUnit}
            onChange={(e) => set('weightUnit', e.target.value as WeightUnit)}
            className="h-9 rounded-md border-0 bg-transparent pr-1 text-sm font-semibold text-ink-soft focus:outline focus:outline-2 focus:outline-brand"
          >
            {WEIGHT_UNITS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        }
      />
    </div>
  );
}
