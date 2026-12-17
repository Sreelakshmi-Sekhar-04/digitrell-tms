/**
 * Picks from the user's booking history (pure). The server already leaves out cancelled shipments and those with a
 * rejected approval, groups shipments of the same kind (places, truck and goods) and counts them.
 */
import type { RecentShipment } from './flow';

/** The kind of shipment booked most often; the newest wins a tie (the list is newest first). */
export function mostBooked(list: RecentShipment[]): RecentShipment | undefined {
  let best: RecentShipment | undefined;
  for (const r of list) if (r.card && (!best || r.card.times > best.card!.times)) best = r;
  return best;
}
