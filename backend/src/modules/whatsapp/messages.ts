/** All WhatsApp copy: plain English, at most 300 characters, no money (no budget, rate or freight). */

export const MAX_TEXT = 300;
const cut = (s: string) => (s.length <= MAX_TEXT ? s : `${s.slice(0, MAX_TEXT - 1)}…`);

/** The five named parameters of the approved assignment template, in order. */
export function assignedParams(p: { tripNumber: string; route: string; reportingTime: string; truckNumber: string; pickupAddress: string }) {
  const v = (s: string) => (s.trim() ? s : '-'); // Wati rejects an empty parameter
  return [
    { name: 'trip_number', value: v(p.tripNumber) },
    { name: 'route', value: v(p.route) },
    { name: 'reporting_time', value: v(p.reportingTime) },
    { name: 'truck_number', value: v(p.truckNumber) },
    { name: 'pickup_address', value: v(p.pickupAddress) },
  ];
}

export const MSG = {
  off: (tripNumber: string) => cut(`You're off ${tripNumber}.`),
  cancelled: (tripNumber: string) => cut(`${tripNumber} was cancelled.`),
  rescheduled: (tripNumber: string, when: string) => cut(`${tripNumber} rescheduled: ${when}.`),
};
