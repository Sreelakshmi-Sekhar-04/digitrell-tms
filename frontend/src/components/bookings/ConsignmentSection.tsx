import { useApi } from '@/hooks/useApi';
import { SelectField, TextField } from '@/components/ui/Field';
import type { SectionProps } from '@/components/bookings/RouteSection';
import {
  DELIVERY_TYPE_OPTIONS,
  FREIGHT_TERM_OPTIONS,
  RISK_OPTIONS,
  freightTermsLabel,
  riskLabel,
} from '@/constants/lr.constants';
import type { Policy } from '@/types/policy.types';

/** Consignment terms printed on the LR. Empty choices use the defaults set in Policies. */
export function ConsignmentSection({ form, errors, set }: SectionProps) {
  const policy = useApi<{ policy: Policy }>('/policies').data?.policy;
  const dflt = (label: string) => (label ? `Default (${label})` : 'Default');
  return (
    <div className="flex flex-col gap-3 border-t border-line-faint pt-4">
      <div className="text-sm font-semibold text-ink">
        Consignment terms for the LR <span className="font-normal text-ink-muted">(defaults from Policies)</span>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <SelectField
          label="Delivery"
          value={form.deliveryType || 'DOOR'}
          onChange={(e) => set('deliveryType', e.target.value)}
          error={errors.deliveryType}
        >
          {DELIVERY_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Freight terms"
          value={form.freightTerms ?? ''}
          onChange={(e) => set('freightTerms', e.target.value)}
          error={errors.freightTerms}
        >
          <option value="">{dflt(freightTermsLabel(policy?.freightTerms))}</option>
          {FREIGHT_TERM_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Risk"
          value={form.riskType ?? ''}
          onChange={(e) => set('riskType', e.target.value)}
          error={errors.riskType}
        >
          <option value="">{dflt(riskLabel(policy?.riskType))}</option>
          {RISK_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
      </div>
      <TextField
        label="Insurance"
        optional
        maxLength={120}
        value={form.insuranceNote ?? ''}
        onChange={(e) => set('insuranceNote', e.target.value)}
        error={errors.insuranceNote}
        placeholder={policy?.insuranceNote || "e.g. Covered by consignor's transit policy no. 1234"}
        help={policy?.insuranceNote ? 'Leave empty to use the default from Policies.' : undefined}
      />
    </div>
  );
}
