import { toNumber } from '../../../utils/number.utils';
import { occupiedSlots } from '../fleet/occupancy';
import { busyMessage, licenceTooLow } from './assignment.service';

/**
 * Why no truck and driver can be suggested, for the carrier's own screens only (never the shipper's). `message` is the
 * fact, `advice` what to do, `names` the words a chat may show in bold, `trips` the undelivered trips to finish first.
 */
export interface NoSuggestion {
  message: string;
  advice: string | null;
  names: string[];
  trips: { id: string; number: string }[];
}

type TruckRow = { id: string; number: string; truckType: string; matchesType: boolean; status: string; note: string; capacityKg: number | null };
type DriverRow = { id: string; name: string; licenceClass: string | null; status: string; note: string };

/** The cause behind `why` (the suggestion rule's short answer): an undelivered trip, dates, leave, papers or licence. */
export async function explainNoSuggestion(
  carrierId: string,
  trip: { id: string; weightKg?: unknown },
  trucks: TruckRow[],
  drivers: DriverRow[],
  why: string,
): Promise<NoSuggestion> {
  const plain = (message: string, names: string[] = []): NoSuggestion => ({ message, advice: null, names, trips: [] });
  const weight = toNumber(trip.weightKg as never) ?? 0;
  const fits = trucks.filter((t) => t.matchesType && (t.capacityKg == null || t.capacityKg >= weight));
  if (!fits.length) return plain(why); // no truck of the type, or none big enough

  const onRoad = (await occupiedSlots({ carrierId }, trip.id)).filter((s) => s.onRoad);
  const held = (id: string) => onRoad.find((s) => s.truckId === id || s.driverId === id);
  const busy = (row: { id: string; status: string }) => row.status === 'ON_TRIP';

  const usable = fits.filter((t) => t.status === 'READY' || t.status === 'EXPIRING');
  const truck = usable.length
    ? undefined
    : (fits.find((t) => busy(t) && held(t.id)) ?? fits.find(busy) ?? fits.find((t) => t.status === 'BLOCKED'));
  const covering = drivers.filter(
    (d) => d.licenceClass && (usable.length ? usable : fits).some((t) => !licenceTooLow(d.licenceClass!, t.truckType, t.capacityKg)),
  );
  const licensed = covering.filter((d) => d.status !== 'BLOCKED');
  const driver = licensed.some((d) => d.status === 'FREE')
    ? undefined
    : (licensed.find((d) => busy(d) && held(d.id)) ?? licensed.find((d) => d.status === 'LEAVE') ?? licensed.find(busy) ?? covering[0]);

  const truckTrip = truck && busy(truck) ? held(truck.id) : undefined;
  const driverTrip = driver && busy(driver) ? held(driver.id) : undefined;
  const trips = [truckTrip, driverTrip]
    .filter((s, i, all) => s && all.findIndex((x) => x?.tripId === s.tripId) === i)
    .map((s) => ({ id: s!.tripId, number: s!.number }));
  const names = [truck?.number, driver?.name, ...trips.map((t) => t.number)].filter((x): x is string => !!x);

  if (truckTrip && driverTrip && truckTrip.tripId === driverTrip.tripId)
    return {
      message: `${truck!.number} and ${driver!.name} are still on ${truckTrip.number}, which is not delivered yet.`,
      advice: 'Finish that trip, then assign them here.',
      names,
      trips,
    };

  const still = (who: string, on: string) => `${who} is still on ${on}, which is not delivered yet.`;
  const truckSays = !truck
    ? ''
    : truckTrip
      ? still(truck.number, truckTrip.number)
      : busy(truck)
        ? busyMessage(truck.number, truck.note.replace(/^On /, ''))
        : `${truck.number}: ${truck.note}.`;
  const driverSays = !driver
    ? ''
    : driverTrip
      ? still(driver.name, driverTrip.number)
      : driver.status === 'LEAVE'
        ? `${driver.name} is on leave ${driver.note.replace(/^On leave /, '')}.`
        : busy(driver)
          ? busyMessage(driver.name, driver.note.replace(/^On /, ''))
          : `${driver.name}: ${driver.note}.`;
  const message = [truckSays, driverSays].filter(Boolean).join(' ');
  if (!message) return plain(why);
  return { message, advice: trips.length ? `Finish ${trips.length > 1 ? 'those trips' : 'that trip'}, then assign here.` : null, names, trips };
}
