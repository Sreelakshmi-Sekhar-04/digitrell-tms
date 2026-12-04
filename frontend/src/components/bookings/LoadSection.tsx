import { TextField } from '@/components/ui/Field';
import { ChoiceChips, toRupeeInput } from '@/components/ui/Choice';
import { TRUCK_TYPES } from '@/constants/master.constants';
import type { SectionProps } from '@/components/bookings/RouteSection';
import { MaterialsField } from '@/components/bookings/MaterialsField';

/** Truck type, materials (with package counts and sizes) and delivery order number. */
export function LoadSection({ form, errors, set, clearErrors }: SectionProps) {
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
      <MaterialsField
        materials={form.materials}
        oversized={form.oversized}
        onChange={(rows) => set('materials', rows)}
        onOversizedChange={(v) => set('oversized', v)}
        errors={errors}
        clearErrors={clearErrors}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label="Delivery order no."
          optional
          value={form.deliveryOrderNo}
          onChange={(e) => set('deliveryOrderNo', e.target.value)}
          error={errors.deliveryOrderNo}
          placeholder="e.g. DO-10458"
        />
        <TextField
          label="Budget (₹)"
          optional
          inputMode="numeric"
          value={form.budget}
          onChange={(e) => set('budget', toRupeeInput(e.target.value))}
          error={errors.budget}
          help="Only you see this. Carriers over it are flagged, never blocked."
          placeholder="e.g. 45,000"
        />
      </div>
    </>
  );
}
