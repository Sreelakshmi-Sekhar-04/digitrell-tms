import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';
import { LocationField } from '@/components/carrier/road/LocationField';
import { toRupeeInput } from '@/components/ui/Choice';
import { truckOptionText, useVehicleTypes } from '@/hooks/useVehicleTypes';
import type { RateLineForm } from '@/types/master.types';

interface Props {
  lines: RateLineForm[];
  errors: Record<string, string>;
  canManage: boolean;
  onChange: (i: number, k: keyof Omit<RateLineForm, 'key'>, v: string) => void;
  onRemove: (i: number) => void;
  onAdd: () => void;
  /** Cities already in use (saved addresses), suggested first. */
  cities?: string[];
}

/** The rate rows of a rate card: lane, truck type, freight, detention and transit. */
export function RateLinesEditor({ lines, errors, canManage, onChange, onRemove, onAdd, cities }: Props) {
  const { truckTypes } = useVehicleTypes();
  return (
    <div>
      <h3 className="mb-1 text-[13px] font-semibold text-ink-soft">Rates</h3>
      {errors.lines && (
        <p role="alert" className="mb-2 text-xs font-semibold text-tone-danger">
          {errors.lines}
        </p>
      )}
      <ol className="flex flex-col gap-3">
        {lines.map((l, i) => (
          <li key={l.key} className="rounded-xl border border-line p-3.5" aria-label={`Rate ${i + 1}`}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Rate {i + 1}</span>
              {canManage && lines.length > 1 && (
                <Button size="sm" variant="ghost" onClick={() => onRemove(i)} aria-label={`Remove rate ${i + 1}`}>
                  Remove
                </Button>
              )}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <LocationField
                label="Pickup city"
                required
                nameOnly
                tripCities={cities}
                value={l.origin}
                onChange={(v) => onChange(i, 'origin', v)}
                error={errors[`lines.${i}.origin`]}
                placeholder="e.g. Chennai"
              />
              <LocationField
                label="Drop city"
                required
                nameOnly
                tripCities={cities}
                value={l.destination}
                onChange={(v) => onChange(i, 'destination', v)}
                error={errors[`lines.${i}.destination`]}
                placeholder="e.g. Bengaluru"
              />
              <SelectField
                label="Truck type"
                required
                value={l.truckType}
                onChange={(e) => onChange(i, 'truckType', e.target.value)}
                error={errors[`lines.${i}.truckType`]}
              >
                <option value="">Choose</option>
                {truckTypes.map((t) => (
                  <option key={t.id} value={t.name}>
                    {truckOptionText(t)}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="Freight per shipment (₹)"
                required
                inputMode="numeric"
                value={l.rate}
                onChange={(e) => onChange(i, 'rate', toRupeeInput(e.target.value))}
                error={errors[`lines.${i}.rate`]}
                placeholder="e.g. 44,500"
              />
              <TextField
                label="Detention per day (₹)"
                optional
                inputMode="numeric"
                value={l.detentionPerDay}
                onChange={(e) => onChange(i, 'detentionPerDay', toRupeeInput(e.target.value))}
                error={errors[`lines.${i}.detentionPerDay`]}
                placeholder="e.g. 1,500"
              />
              <TextField
                label="Free waiting time (hours)"
                optional
                inputMode="numeric"
                value={l.freeHours}
                onChange={(e) => onChange(i, 'freeHours', e.target.value.replace(/\D/g, '').slice(0, 2))}
                error={errors[`lines.${i}.freeHours`]}
                placeholder="e.g. 4"
                help="Before detention starts."
              />
              <TextField
                label="Transit days"
                optional
                inputMode="numeric"
                value={l.transitDays}
                onChange={(e) => onChange(i, 'transitDays', e.target.value.replace(/\D/g, '').slice(0, 2))}
                error={errors[`lines.${i}.transitDays`]}
                placeholder="e.g. 2"
              />
            </div>
          </li>
        ))}
      </ol>
      {canManage && (
        <Button size="sm" variant="ghost" className="mt-2" onClick={onAdd}>
          + Add another rate
        </Button>
      )}
    </div>
  );
}
