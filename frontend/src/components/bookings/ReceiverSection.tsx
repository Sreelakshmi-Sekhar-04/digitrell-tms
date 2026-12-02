import { TextField } from '@/components/ui/Field';
import type { SectionProps } from '@/components/bookings/RouteSection';

/** Optional receiver contact at the drop, and notes for the carrier. */
export function ReceiverSection({ form, errors, set }: SectionProps) {
  return (
    <div className="flex flex-col gap-4 border-t border-line-faint pt-4">
      <div>
        <div className="mb-2 text-sm font-semibold text-ink">
          Receiver at the drop <span className="font-normal text-ink-muted">(optional)</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            label="Name"
            value={form.receiverName}
            onChange={(e) => set('receiverName', e.target.value)}
            error={errors.receiverName}
            placeholder="e.g. Ravi Kumar"
            autoComplete="off"
          />
          <TextField
            label="Mobile"
            inputMode="tel"
            value={form.receiverPhone}
            onChange={(e) => set('receiverPhone', e.target.value.replace(/[^\d+\s]/g, ''))}
            error={errors.receiverPhone}
            placeholder="98765 43210"
            autoComplete="off"
          />
        </div>
        <p className="mt-1.5 text-xs text-ink-muted">The receiver gets the ETA and the delivery code.</p>
      </div>
      <TextField
        label="Notes for carrier"
        optional
        value={form.notes}
        onChange={(e) => set('notes', e.target.value)}
        error={errors.notes}
        placeholder="e.g. tarpaulin needed"
      />
    </div>
  );
}
