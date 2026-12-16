'use client';

import { SelectField } from '@/components/ui/Field';
import { REASON_NOTE_MAX } from '@/constants/trip-reason.constants';
import { CARRIER_REASON_OPTIONS } from '@/constants/carrier.reasons';

/** "Reason for delay" select and note, shown when a new ETA is entered. Errors come from the server (field names category and note). */
export function DelayReasonFields({
  category,
  note,
  required,
  errors,
  onCategory,
  onNote,
}: {
  category: string;
  note: string;
  required: boolean;
  errors: { category?: string; note?: string };
  onCategory: (v: string) => void;
  onNote: (v: string) => void;
}) {
  return (
    <div className="flex w-full flex-wrap items-start gap-3">
      <div className="w-full max-w-xs">
        <SelectField
          label="Reason for delay"
          required={required}
          optional={!required}
          value={category}
          error={errors.category}
          onChange={(e) => onCategory(e.target.value)}
        >
          <option value="">Select a reason</option>
          {CARRIER_REASON_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
      </div>
      <label className="flex w-full max-w-xs flex-col gap-1 text-[13px]">
        <span className="font-medium">Note {category === 'OTHER' ? '(required)' : '(optional)'}</span>
        <textarea
          value={note}
          maxLength={REASON_NOTE_MAX}
          rows={2}
          onChange={(e) => onNote(e.target.value)}
          aria-invalid={errors.note ? true : undefined}
          className={`rounded-btn border bg-white px-3 py-2 text-sm ${errors.note ? 'border-[#B91C1C]' : 'border-line-strong'}`}
        />
        {errors.note && <span className="text-[12.5px] text-[#B91C1C]">{errors.note}</span>}
      </label>
    </div>
  );
}
