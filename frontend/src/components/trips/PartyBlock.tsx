import { prettyPhone } from '@/utils/format.utils';
import type { LocationParty } from '@/types/master.types';

/**
 * A pickup or delivery on a shipment: location name, then the consignor / consignee company, GSTIN, full
 * address with state and PIN, and contact. Without party details (not yet the carrier's load) only the
 * location and city show.
 */
export function PartyBlock({
  place,
  party,
}: {
  place: { name: string; city: string; line1: string | null };
  party: LocationParty | null;
}) {
  if (!party)
    return (
      <>
        {place.name}, {place.city}
        {place.line1 && <div className="text-xs text-ink-muted">{place.line1}</div>}
      </>
    );
  const where = [party.city, [party.state, party.pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const phone = party.contactPhone ? prettyPhone(party.contactPhone) : null;
  return (
    <>
      <div>
        {party.name ? <span className="font-semibold">{party.name}</span> : place.name}
        {party.name && <span className="font-normal text-ink-muted"> · {place.name}</span>}
      </div>
      {party.gstin && <div className="tabular text-xs font-normal text-ink-muted">GSTIN {party.gstin}</div>}
      <div className="text-xs font-normal text-ink-muted">
        {party.line1}, {where}
      </div>
      {(party.contactName || phone) && (
        <div className="text-xs font-normal text-ink-muted">
          Contact: {party.contactName}
          {party.contactName && phone ? ' · ' : ''}
          {phone && (
            <a href={`tel:${party.contactPhone!.replace(/[^\d+]/g, '')}`} className="inline-flex items-center font-medium text-brand-dark hover:underline touch:min-h-[44px]">
              {phone}
            </a>
          )}
        </div>
      )}
    </>
  );
}
