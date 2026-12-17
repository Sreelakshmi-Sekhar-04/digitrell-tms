import type { AvailabilityTruck, RouteAvailabilityData } from '@/types/booking.types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "17 Dec" from YYYY-MM-DD. */
const shortDay = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''}`;
/** "on 17 Dec", or "today" when the shipper has not chosen a date. */
export const onDay = (data: Pick<RouteAvailabilityData, 'date' | 'dateChosen'>) =>
  data.dateChosen ? `on ${shortDay(data.date)}` : 'today';

/** The words for one truck type at one carrier. They never say "available" for a carrier that only runs the route. */
export function fleetText(t: Pick<AvailabilityTruck, 'fleet' | 'freeCount'>, when: string) {
  switch (t.fleet) {
    case 'FREE':
      return `${t.freeCount ?? 0} free ${when}`;
    case 'NONE_FREE':
      return `None free ${when}`;
    case 'NO_TRUCK':
      return 'No truck of this type recorded';
    default:
      return 'Carrier confirms the truck';
  }
}
