import { IST_TIME_ZONE } from '../../constants/time.constants';
import { notifyShipper, shortTitle } from './notification.service';

/** "19 Dec 08:00" in IST. */
function pickupText(at: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: IST_TIME_ZONE,
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return `${p.day} ${p.month} ${p.hour}:${p.minute}`;
}

/** Bell for the shipper's users when the carrier assigns (or changes) the truck. No vendor, cost or margin; the
 * driver's phone stays on the trip page. Never throws. */
export async function notifyTruckAssigned(
  shipperId: string,
  tripId: string,
  number: string,
  changed: boolean,
  d: { truckNumber: string | null; driverName: string | null; pickupEta?: Date | null },
) {
  try {
    const body = [d.driverName ? `Driver ${d.driverName}` : '', d.pickupEta ? `pickup ${pickupText(d.pickupEta)}` : '']
      .filter(Boolean)
      .join(' · ');
    await notifyShipper(shipperId, {
      kind: changed ? 'TRUCK_CHANGED' : 'TRUCK_ASSIGNED',
      tripId,
      title: shortTitle(`${number} ${changed ? 'truck changed' : 'truck assigned'}${d.truckNumber ? `: ${d.truckNumber}` : ''}`),
      body: body || undefined,
    });
  } catch {
    /* a bell must not fail the assignment */
  }
}
