import { SelectField, TextField } from '@/components/ui/Field';
import { WEIGHT_PLACEHOLDER, WEIGHT_UNITS } from '@/constants/booking.constants';
import type { WeightUnit } from '@/types/booking.types';
import { ChoiceChips, toRupeeInput } from '@/components/ui/Choice';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import type { SectionProps } from '@/components/bookings/RouteSection';
import { MaterialsField } from '@/components/bookings/MaterialsField';

/** Truck type, body type, weight, materials (with package counts and sizes), delivery order number and budget. */
export function LoadSection({ form, errors, set, clearErrors }: SectionProps) {
  const { truckChips, bodyTypes } = useVehicleTypes();
  return (
    <>
      <ChoiceChips
        label="Truck type"
        required
        options={truckChips}
        value={form.truckType}
        onChange={(v) => set('truckType', v)}
        error={errors.truckType}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
        <SelectField
          label="Body type"
          optional
          value={form.bodyType ?? ''}
          onChange={(e) => set('bodyType', e.target.value)}
          error={errors.bodyType}
        >
          <option value="">Any body type</option>
          {bodyTypes.map((b) => (
            <option key={b.id} value={b.name}>
              {b.name}
            </option>
          ))}
        </SelectField>
      </div>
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
