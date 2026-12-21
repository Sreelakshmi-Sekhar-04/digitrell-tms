import { notifyDriver, shortTitle, whenText } from './notification.service';
import { NOTICE } from './notification.kinds';

/** What a driver's notice needs of a trip (a loaded TripFull fits). */
interface TripFacts {
  id: string;
  number: string;
  pickupDate: Date | null;
  reportingAt?: Date | null;
  pickupEta?: Date | null;
  pickupAddress?: { city: string } | null;
  dropAddress?: { city: string } | null;
}

/** The time the driver is expected: the reporting time or pickup ETA when set, else the pickup date. */
const startText = (t: TripFacts) => {
  const at = t.reportingAt ?? t.pickupEta;
  return at ? whenText(at) : whenText(t.pickupDate, false);
};

/** "SH-24190 assigned: Chennai → Bengaluru, Sat 19 Dec 9:00, TN 09 AB 1234". Only reaches a driver who has a login. */
export function tellDriverAssigned(driverId: string | null | undefined, t: TripFacts, truckNumber: string) {
  const route = `${t.pickupAddress?.city ?? '?'} → ${t.dropAddress?.city ?? '?'}`;
  return notifyDriver(driverId, {
    kind: NOTICE.DRIVER_ASSIGNED,
    tripId: t.id,
    title: shortTitle(`${t.number} assigned: ${route}, ${[startText(t), truckNumber].filter(Boolean).join(', ')}`),
  });
}

/** After a carrier user resets the driver's app password (the driver is signed out everywhere). */
export const tellDriverPasswordReset = (driverId: string, by: string) =>
  notifyDriver(driverId, { kind: NOTICE.DRIVER_PASSWORD_RESET, title: shortTitle(`Your password was reset by ${by}`) });

export const tellDriverOff = (driverId: string | null | undefined, t: TripFacts) =>
  notifyDriver(driverId, { kind: NOTICE.DRIVER_UNASSIGNED, tripId: t.id, title: `You're off ${t.number}` });

export const tellDriverRescheduled = (driverId: string | null | undefined, t: TripFacts) =>
  notifyDriver(driverId, {
    kind: NOTICE.TRIP_RESCHEDULED,
    tripId: t.id,
    title: shortTitle(`${t.number} rescheduled: ${startText(t)}`),
  });

export const tellDriverCancelled = (driverId: string | null | undefined, t: { id: string; number: string }) =>
  notifyDriver(driverId, { kind: 'TRIP_CANCELLED', tripId: t.id, title: `${t.number} was cancelled` });

export const tellDriverLr = (driverId: string | null | undefined, t: { id: string; number: string }, lr: string) =>
  notifyDriver(driverId, { kind: NOTICE.LR_ISSUED, tripId: t.id, title: shortTitle(`${t.number} LR issued: ${lr}`) });
