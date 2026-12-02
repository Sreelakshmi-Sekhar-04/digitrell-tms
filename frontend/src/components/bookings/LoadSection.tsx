import { TextField } from '@/components/ui/Field';
import { ChoiceChips } from '@/components/ui/Choice';
import { TRUCK_TYPES } from '@/constants/master.constants';
import type { SectionProps } from '@/components/bookings/RouteSection';

/** Truck type, material and delivery order number. */
export function LoadSection({ form, errors, set }: SectionProps) {
  return (
    <>
      <ChoiceChips
        label="Truck type"
        required
        options={TRUCK_TYPES.map((t) => ({ value: t, label: t }))}
        value={form.truckType}
        onChange={(v) => set('truckType', v)}
        error={errors.truckType}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label="Material"
          required
          value={form.material}
          onChange={(e) => set('material', e.target.value)}
          error={errors.material}
          placeholder="e.g. Biscuits (packed cartons)"
        />
        <TextField
          label="Delivery order no."
          optional
          value={form.deliveryOrderNo}
          onChange={(e) => set('deliveryOrderNo', e.target.value)}
          error={errors.deliveryOrderNo}
          placeholder="e.g. DO-10458"
        />
      </div>
    </>
  );
}
