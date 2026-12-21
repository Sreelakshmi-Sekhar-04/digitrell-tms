import { prettyPhone } from '@/utils/format.utils';
import { locationMissing } from '@/utils/master.utils';
import type { Address } from '@/types/master.types';

/**
 * The company at the chosen location, filled in from Master data > Locations: consignor at the pickup,
 * consignee at the delivery, with GSTIN, address, state and PIN, and contact. These go on the LR, the
 * e-way bill and the delivery. A location saved before these were asked says what is missing.
 */
export function LocationParty({
  location: a,
  role,
  onEdit,
}: {
  location: Address;
  role: 'Consignor' | 'Consignee';
  onEdit: () => void;
}) {
  const missing = locationMissing(a);
  const place = [a.city, [a.state, a.pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const contact = [a.contactName, a.contactPhone ? prettyPhone(a.contactPhone) : null].filter(Boolean).join(' · ');
  return (
    <div
      className="mt-2 rounded-lg border border-line bg-[#FAFBFB] px-3 py-2 text-xs leading-relaxed"
      aria-label={`${role} details`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="text-ink-muted">{role}: </span>
          <span className="text-[13px] font-semibold">{a.consigneeName ?? '—'}</span>
          {a.gstin && <span className="tabular text-ink-muted"> · GSTIN {a.gstin}</span>}
        </div>
        <button type="button" className="shrink-0 font-semibold text-brand-dark underline" onClick={onEdit}>
          {missing.length ? 'Complete' : 'Edit'}
        </button>
      </div>
      <div className="text-ink-soft">
        {a.line1}, {place}
      </div>
      {contact && <div className="text-ink-muted">Contact: {contact}</div>}
      {missing.length > 0 && (
        <div className="mt-0.5 font-semibold text-tone-action">
          Missing {missing.join(', ')}: needed on the LR and e-way bill.
        </div>
      )}
    </div>
  );
}
