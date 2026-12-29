import { expect, type APIRequestContext } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { awardedTrip, refs } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

// Carrier-issued LR: an awarded trip with a truck assigned by the carrier.

const isoDay = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const rnd = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');

/** A fresh Kaveri truck and driver (shared seed ones stay "busy" once assigned). */
export async function freshFleet(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const tRes = await vijay.post('/carrier/trucks', {
    number: `TN${10 + Math.floor(Math.random() * 89)}LR${1000 + Math.floor(Math.random() * 8999)}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000,
    rcExpiry: isoDay(900), insuranceExpiry: isoDay(300), permitExpiry: isoDay(300), fitnessExpiry: isoDay(300), pucExpiry: isoDay(100),
  });
  expect(tRes.status(), await tRes.text()).toBe(201);
  const dRes = await vijay.post('/carrier/drivers', { name: `Lr Driver ${rnd(4)}`, phone: `+9197${rnd(8)}`, licenceNumber: `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`, licenceClass: 'HGV', licenceExpiry: isoDay(700) });
  expect(dRes.status(), await dRes.text()).toBe(201);
  return { truck: (await tRes.json()).truck as { id: string; number: string }, driver: (await dRes.json()).driver as { id: string; name: string } };
}

/** Pune to Hyderabad trip awarded to Kaveri, then Kaveri assigns a truck and driver: TRUCK_CONFIRMED, no LR yet. */
export async function assignedTrip(request: APIRequestContext, client: Client, r: Awaited<ReturnType<typeof refs>>) {
  const trip = await awardedTrip(request, client, r, { pune: true });
  const f = await freshFleet(request);
  const vijay = await asUser(request, USERS.carrier);
  const res = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id });
  expect(res.status(), await res.text()).toBe(200);
  return { ...trip, ...f };
}

/** A 12-digit e-way bill number of its own (one number cannot be live on two shipments). */
export const ewayNumber = () => `${1 + Math.floor(Math.random() * 9)}${rnd(11)}`;

/**
 * The carrier records an e-way bill it already has against the shipment. Issuing the LR no longer takes a number:
 * bills are their own records, shown on the LR, the driver app and the trip pages.
 */
export async function recordEwayBill(request: APIRequestContext, tripId: string, number = ewayNumber()) {
  const res = await (await asUser(request, USERS.carrier)).post(`/carrier/loads/${tripId}/eway/manual`, {
    number, validUntil: new Date(Date.now() + 2 * 86400_000).toISOString(), reason: 'Bill already made on the portal',
  });
  expect(res.status(), await res.text()).toBe(201);
  return number;
}

export const PRIYA = { email: 'priya@sunrisefoods.test', password: 'Shipper@123' }; // Sunrise approver

/** Assigned trip whose LR the carrier has issued: READY_FOR_PICKUP. */
export async function readyTrip(request: APIRequestContext, client: Client, r: Awaited<ReturnType<typeof refs>>) {
  const trip = await assignedTrip(request, client, r);
  // The carrier issues the LR now (POST /carrier/loads/:id/lr); `client` (the shipper) is kept for the signature.
  const res = await (await asUser(request, USERS.carrier)).post(`/carrier/loads/${trip.id}/lr`, {});
  expect(res.status(), await res.text()).toBe(200);
  return { ...trip, lrNumber: (await res.json()).lrNumber as string };
}

/** The carrier's own steps (no integration endpoints): reached pickup, loaded with an ETA. */
export async function loadedTrip(request: APIRequestContext, client: Client, r: Awaited<ReturnType<typeof refs>>) {
  const trip = await readyTrip(request, client, r);
  const divya = await asUser(request, USERS.carrierTraffic);
  expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' })).status()).toBe(200);
  expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'LOADED', eta: new Date(Date.now() + 86400_000).toISOString() })).status()).toBe(200);
  return trip;
}

/** The SMS the consignee would get (development only, no SMS gateway), as the shipper's trip page shows it. */
export async function deliverySms(request: APIRequestContext, tripId: string) {
  const anita = await asUser(request, USERS.shipperHead);
  return ((await (await anita.get(`/trips/${tripId}`)).json()).trip.deliveryCode?.devSms ?? '') as string;
}

/** The consignee's delivery code, read from the development SMS (the API never returns the code itself). */
export async function deliveryCode(request: APIRequestContext, tripId: string) {
  const sms = await deliverySms(request, tripId);
  const code = /delivery code (\d{6})/.exec(sms)?.[1];
  expect(code, `no code in the dev SMS: ${sms}`).toBeTruthy();
  return code!;
}

/** The consignee's one-time link token, from the development SMS. */
export async function deliveryLinkToken(request: APIRequestContext, tripId: string) {
  const token = /\/deliver\/([A-Za-z0-9_-]+)/.exec(await deliverySms(request, tripId))?.[1];
  expect(token).toBeTruthy();
  return token!;
}

/** Packages booked on the helper trips (one line of 10 cartons). */
export const BOOKED = 10;

/** In transit, reached drop and delivered by the carrier. */
export async function deliveredByCarrier(request: APIRequestContext, client: Client, r: Awaited<ReturnType<typeof refs>>, damaged = 0) {
  const trip = await loadedTrip(request, client, r);
  const divya = await asUser(request, USERS.carrierTraffic);
  expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
  const otp = await deliveryCode(request, trip.id);
  const res = await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED - damaged, damagedQty: damaged, otp });
  expect(res.status(), await res.text()).toBe(200);
  return trip;
}
