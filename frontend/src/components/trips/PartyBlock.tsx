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
  const contact = [party.contactName, party.contactPhone ? prettyPhone(party.contactPhone) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      <div>
        {party.name ? <span className="font-semibold">{party.name}</span> : place.name}
        {party.name && <span className="text-ink-muted"> · {place.name}</span>}
      </div>
      {party.gstin && <div className="tabular text-xs text-ink-muted">GSTIN {party.gstin}</div>}
      <div className="text-xs text-ink-muted">
        {party.line1}, {where}
      </div>
      {contact && <div className="text-xs text-ink-muted">Contact: {contact}</div>}
    </>
  );
}
