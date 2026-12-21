import { IST_TIME_ZONE } from '../../constants/time.constants';
import { notifyShipper } from './notification.service';

/** "98765 43210" from "+919876543210" or "9876543210"; anything else is shown as stored. */
function phoneText(phone: string | null | undefined) {
  const digits = (phone ?? '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : '';
  return ten ? `${ten.slice(0, 5)} ${ten.slice(5)}` : (phone ?? '').trim();
}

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

/** Bell for the shipper's users when the carrier assigns (or changes) the truck. No vendor, cost or margin. Never throws. */
export async function notifyTruckAssigned(
  shipperId: string,
  tripId: string,
  number: string,
  changed: boolean,
  d: { truckNumber: string | null; driverName: string | null; driverPhone: string | null; pickupEta?: Date | null },
) {
  try {
    const driver = d.driverName ? `driver ${d.driverName}${d.driverPhone ? ` (${phoneText(d.driverPhone)})` : ''}` : '';
    const body = [d.truckNumber, driver, d.pickupEta ? `pickup ${pickupText(d.pickupEta)}` : '']
      .filter(Boolean)
      .join(' · ');
    await notifyShipper(shipperId, {
      kind: changed ? 'TRUCK_CHANGED' : 'TRUCK_ASSIGNED',
      tripId,
      title: `${changed ? 'Truck changed' : 'Truck assigned'} for ${number}`,
      body: body || undefined,
    });
  } catch {
    /* a bell must not fail the assignment */
  }
}
