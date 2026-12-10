'use client';

import { TextField } from '@/components/ui/Field';
import type { ConsigneeForm } from '@/types/consignee.types';

/** The consignee form (master drawer and inline create on the booking form). */
export function ConsigneeFormFields({
  form,
  errors,
  onChange,
  compact = false,
}: {
  form: ConsigneeForm;
  errors: Record<string, string>;
  onChange: (k: keyof ConsigneeForm, v: string) => void;
  compact?: boolean;
}) {
  const f = (k: keyof ConsigneeForm) => ({ value: form[k], error: errors[k], onChange: (e: { target: { value: string } }) => onChange(k, e.target.value) });
  return (
    <>
      <TextField label="Consignee or company name" required {...f('name')} placeholder="e.g. Medchal DC Receiving" />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField label="Mobile" required inputMode="tel" {...f('mobile')} placeholder="98765 43210" />
        <TextField label="Contact person" optional {...f('contactName')} />
      </div>
      {!compact && (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField label="Email" optional type="email" {...f('email')} />
          <TextField label="Alternate phone" optional inputMode="tel" {...f('altPhone')} />
        </div>
      )}
      <TextField label="Address line 1" optional {...f('line1')} placeholder="Plot, street, area" />
      {!compact && <TextField label="Address line 2" optional {...f('line2')} />}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <TextField label="City" optional {...f('city')} />
        <TextField label="State" optional {...f('state')} />
      </div>
      {!compact && (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <TextField label="Postal code" optional inputMode="numeric" {...f('postalCode')} />
          <TextField label="Country" optional {...f('country')} />
        </div>
      )}
      {!compact && (
        <TextField
          label="Delivery location details"
          optional
          {...f('deliveryNotes')}
          placeholder="Dock, gate, receiving hours"
          help="The driver sees this on the trip."
        />
      )}
    </>
  );
}
