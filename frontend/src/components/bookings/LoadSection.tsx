import { TextField } from '@/components/ui/Field';
import { WEIGHT_PLACEHOLDER, WEIGHT_UNITS } from '@/constants/booking.constants';
import type { BookingHabitsData, WeightUnit } from '@/types/booking.types';
import { toRupeeInput } from '@/components/ui/Choice';
import type { SectionProps } from '@/components/bookings/RouteSection';
import { declaredKg } from '@/utils/booking.utils';
import { MaterialsField } from '@/components/bookings/MaterialsField';

/** Weight, materials (with package counts and sizes) and the delivery order number. */
export function CargoSection({
  form,
  errors,
  set,
  clearErrors,
  intrastate = null,
  goods,
  lastUnit,
}: SectionProps & { intrastate?: boolean | null; goods?: BookingHabitsData['goods']; lastUnit?: string }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label="Total weight (declared)"
          required
          help="Whole load, used to size the truck. Choose tonnes, kg or pounds."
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
        <TextField
          label="Delivery order no."
          optional
          value={form.deliveryOrderNo}
          onChange={(e) => set('deliveryOrderNo', e.target.value)}
          error={errors.deliveryOrderNo}
          placeholder="e.g. DO-10458"
        />
      </div>
      <MaterialsField
        materials={form.materials}
        oversized={form.oversized}
        onChange={(rows) => set('materials', rows)}
        onOversizedChange={(v) => set('oversized', v)}
        errors={errors}
        clearErrors={clearErrors}
        intrastate={intrastate}
        declaredKg={declaredKg(form.weight, form.weightUnit)}
        goods={goods}
        lastUnit={lastUnit}
        onGoodsWeight={(tonnes) => {
          if (form.weight.trim() || form.materials.length > 1) return;
          set('weightUnit', 't');
          set('weight', String(tonnes));
        }}
      />
    </>
  );
}

/** Optional budget, after the carriers (the truck and body type are chosen in step 3, TruckSuggestions). */
export function BudgetSection({ form, errors, set }: SectionProps) {
  return (
    <div className="max-w-xs">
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
  );
}
