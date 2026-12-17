import Link from 'next/link';
import { SelectField, TextField } from '@/components/ui/Field';
import { istDate, nowIstLocal } from '@/utils/date.utils';
import { QuickPicks } from '@/components/bookings/QuickPicks';
import type { BookingForm } from '@/types/booking.types';
import type { Address } from '@/types/master.types';

export interface SectionProps {
  form: BookingForm;
  errors: Record<string, string>;
  set: <K extends keyof BookingForm>(k: K, v: BookingForm[K]) => void;
  /** Drops the field errors whose key matches (the materials rows are keyed `materials.<row>.<field>`). */
  clearErrors: (match: (key: string) => boolean) => void;
}

const DAYS = [
  { label: 'Today', offset: 0 },
  { label: 'Tomorrow', offset: 1 },
  { label: 'Day after', offset: 2 },
];
const TIMES = ['09:00', '12:00', '15:00'];

/** Element ids the availability panel focuses when it says "change pickup or drop" or "change date". */
export const PICKUP_ID = 'booking-pickup';
export const DROP_ID = 'booking-drop';
export const DATE_ID = 'booking-date';

/** Pickup and drop only: the availability for the route shows as soon as both are chosen. */
export function PlacesSection({
  form,
  errors,
  set,
  pickups,
  drops,
}: SectionProps & { pickups: Address[]; drops: Address[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <SelectField
        id={PICKUP_ID}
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
        id={DROP_ID}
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
    </div>
  );
}

/** Pickup date and reporting time, with one-tap days and times. */
export function TimingSection({ form, errors, set }: SectionProps) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <TextField
          id={DATE_ID}
          label="Pickup date"
          required
          type="date"
          min={istDate(0)}
          value={form.pickupDate}
          onChange={(e) => set('pickupDate', e.target.value)}
          error={errors.pickupDate}
        />
        <QuickPicks
          label="Pickup day"
          testId="booking-day-pick"
          value={form.pickupDate}
          onPick={(v) => set('pickupDate', v)}
          items={DAYS.map((d) => ({ label: d.label, value: istDate(d.offset) }))}
        />
      </div>
      <div>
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
        {form.pickupDate && (
          <QuickPicks
            label="Reporting time on the pickup date"
            testId="booking-time-pick"
            value={form.reportingAt}
            onPick={(v) => set('reportingAt', v)}
            items={TIMES.map((t) => ({ label: t, value: `${form.pickupDate}T${t}` }))}
          />
        )}
      </div>
    </div>
  );
}
