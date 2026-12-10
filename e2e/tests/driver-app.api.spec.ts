import { test, expect } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { PNG, driveToDelivery, freshDriver, tripFor } from './field.helpers';

/** Keys that would carry commercial data; none may appear anywhere in a driver-app response. */
const MONEY = /^(amount|rate|rates|budget|freight|price|cost|costs|invoice|invoices|tariff|quote|quotes|notes|internalNotes|advance|advances|payable|charges)$|(Amount|Rate|Cost|Price|Budget|Freight)$/;
function moneyKeys(v: unknown, path = ''): string[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => moneyKeys(x, `${path}[${i}]`));
  if (v && typeof v === 'object')
    return Object.entries(v).flatMap(([k, x]) => [...(MONEY.test(k) ? [`${path}.${k}`] : []), ...moneyKeys(x, `${path}.${k}`)]);
  return [];
}

test.describe('Driver app API', () => {
  test('a driver login sees only their own trips, with no commercial data, and is notified of the assignment', async ({ request }) => {
    const d = await freshDriver(request);
    const other = await freshDriver(request);
    const mine = await tripFor(request, d.id);
    const theirs = await tripFor(request, other.id);

    const me = await (await d.app.get('/driver/me')).json();
    expect(JSON.stringify(me)).toContain(d.name);

    const list = await (await d.app.get('/driver/trips')).json();
    const ids = list.trips.map((t: { id: string }) => t.id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
    const card = list.trips.find((t: { id: string }) => t.id === mine.id);
    expect(card.nextAction).toEqual({ key: 'ACKNOWLEDGE', label: 'Acknowledge the trip' });

    const detail = await (await d.app.get(`/driver/trips/${mine.id}`)).json();
    expect(detail.trip.number).toBe(mine.number);
    expect(moneyKeys(detail)).toEqual([]);
    expect(moneyKeys(list)).toEqual([]);

    // Another driver's trip is not found (not "forbidden": its existence is not revealed).
    expect((await d.app.get(`/driver/trips/${theirs.id}`)).status()).toBe(404);

    const notes = await (await d.app.get('/notifications')).json();
    expect(notes.notifications.some((n: { kind: string; tripId: string }) => n.kind === 'TRIP_ASSIGNED' && n.tripId === mine.id)).toBe(true);
  });

  test('the workflow runs in order: acknowledge, pickup, loading, depart, arrive, deliver, POD', async ({ request }) => {
    const d = await freshDriver(request);
    const trip = await tripFor(request, d.id, { lr: true });

    // Nothing before acknowledging.
    const early = await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'REACHED_PICKUP' });
    expect(early.status()).toBe(409);
    expect((await d.app.post(`/driver/trips/${trip.id}/acknowledge`)).status()).toBe(200);

    expect((await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'REACHED_PICKUP' })).status()).toBe(200);
    // Loading completed before loading started is refused; so is departing before loading is done.
    expect((await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_DONE' })).status()).toBe(409);
    expect((await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'DEPARTED' })).status()).toBe(409);
    expect((await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_STARTED' })).status()).toBe(200);
    expect((await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_DONE' })).status()).toBe(200);
    const dep = await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() });
    expect(dep.status(), await dep.text()).toBe(200);

    // The existing status model moved: the shipper sees the trip in transit, with timestamps in the activity.
    const anita = await asUser(request, USERS.shipperHead);
    const t1 = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t1.status).toBe('IN_TRANSIT');
    const actions = t1.activity.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['DRIVER_ACKNOWLEDGED', 'TRACK_LOADING_STARTED', 'TRACK_LOADING_DONE']));

    // A location update needs a place.
    expect((await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOCATION' })).status()).toBe(400);
    expect((await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOCATION', location: 'Solapur bypass' })).status()).toBe(200);
    expect((await d.app.post(`/driver/trips/${trip.id}/steps`, { step: 'REACHED_DROP' })).status()).toBe(200);
    const del = await d.app.post(`/driver/trips/${trip.id}/delivered`, { goodQty: 10, damagedQty: 0 });
    expect(del.status(), await del.text()).toBe(200);

    // POD needs a photo.
    expect((await d.app.form(`/driver/trips/${trip.id}/pod`, {})).status()).toBe(400);
    const pod = await d.app.form(`/driver/trips/${trip.id}/pod`, { remarks: 'Signed by stores' }, PNG);
    expect(pod.status(), await pod.text()).toBe(200);
    const after = (await (await d.app.get(`/driver/trips/${trip.id}`)).json()).trip;
    expect(after.podUploaded).toBe(true);
    expect(after.nextAction).toBeNull();
    expect(after.steps.departedAt).toBeTruthy();
    expect(after.delivery.goodQty).toBe(10);

    // Delivered trips leave My Trips for Trip History.
    const active = (await (await d.app.get('/driver/trips')).json()).trips.map((x: { id: string }) => x.id);
    const history = (await (await d.app.get('/driver/trips?scope=history')).json()).trips.map((x: { id: string }) => x.id);
    expect(active).not.toContain(trip.id);
    expect(history).toContain(trip.id);
  });

  test('a driver problem report reaches operations with its photo, and the carrier acknowledges it', async ({ request }) => {
    const d = await freshDriver(request);
    const trip = await tripFor(request, d.id, { lr: true });
    await d.app.post(`/driver/trips/${trip.id}/acknowledge`);

    // Validation: a known kind and a description.
    expect((await d.app.form(`/driver/trips/${trip.id}/reports`, { kind: 'TELEPORT', description: 'x' })).status()).toBe(400);
    expect((await d.app.form(`/driver/trips/${trip.id}/reports`, { kind: 'BREAKDOWN' })).status()).toBe(400);
    const future = new Date(Date.now() + 3600_000).toISOString();
    expect((await d.app.form(`/driver/trips/${trip.id}/reports`, { kind: 'DELAY', description: 'x', occurredAt: future })).status()).toBe(400);

    const res = await d.app.form(
      `/driver/trips/${trip.id}/reports`,
      { kind: 'PICKUP_NOT_READY', description: 'Warehouse says cargo not packed yet', location: 'Chakan gate 2', occurredAt: new Date().toISOString() },
      PNG,
    );
    expect(res.status(), await res.text()).toBe(201);
    const reportId = (await res.json()).reportId as string;

    // The trip status is unchanged and the carrier-exception flow is untouched.
    const anita = await asUser(request, USERS.shipperHead);
    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.status).toBe('READY_FOR_PICKUP');
    const r = t.driverReports.find((x: { id: string }) => x.id === reportId);
    expect(r).toMatchObject({ kind: 'PICKUP_NOT_READY', status: 'REPORTED', location: 'Chakan gate 2', hasPhoto: true });
    expect((await anita.get(`/trips/${trip.id}/driver-reports/${reportId}/file`)).status()).toBe(200);

    const divya = await asUser(request, USERS.carrierTraffic);
    const load = (await (await divya.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(load.driverReports.map((x: { id: string }) => x.id)).toContain(reportId);
    expect((await divya.get(`/carrier/loads/${trip.id}/driver-reports/${reportId}/file`)).status()).toBe(200);

    // Accounts can view but not acknowledge; the traffic manager acknowledges once.
    const suresh = await asUser(request, USERS.carrierAccounts);
    expect((await suresh.post(`/carrier/driver-reports/${reportId}/acknowledge`)).status()).toBe(403);
    expect((await divya.post(`/carrier/driver-reports/${reportId}/acknowledge`)).status()).toBe(200);
    expect((await divya.post(`/carrier/driver-reports/${reportId}/acknowledge`)).status()).toBe(409);

    const mine = (await (await d.app.get(`/driver/trips/${trip.id}`)).json()).trip;
    expect(JSON.stringify(mine)).toContain(reportId);

    // Ops were told.
    const notes = await (await anita.get('/notifications')).json();
    expect(notes.notifications.some((n: { tripId: string; kind: string }) => n.tripId === trip.id && /DRIVER/.test(n.kind))).toBe(true);
  });

  test('reassigning the trip tells both drivers, and the old driver loses access', async ({ request }) => {
    const a = await freshDriver(request);
    const b = await freshDriver(request);
    const trip = await tripFor(request, a.id);
    const vijay = await asUser(request, USERS.carrier);
    const res = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: trip.truck.id, driverId: b.id, override: { reason: 'Driver change' } });
    expect(res.status(), await res.text()).toBe(200);

    expect((await a.app.get(`/driver/trips/${trip.id}`)).status()).toBe(404);
    expect((await b.app.get(`/driver/trips/${trip.id}`)).status()).toBe(200);
    const aNotes = (await (await a.app.get('/notifications')).json()).notifications;
    expect(aNotes.some((n: { kind: string; tripId: string }) => n.kind === 'TRIP_UNASSIGNED' && n.tripId === trip.id)).toBe(true);

    // The change is in the trip's history with the previous driver.
    const anita = await asUser(request, USERS.shipperHead);
    const activity = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.activity as { text: string }[];
    expect(activity.some((x) => x.text.includes(a.name))).toBe(true);
  });

  test('an assigned, busy driver cannot be put on a second overlapping trip', async ({ request }) => {
    const d = await freshDriver(request);
    await tripFor(request, d.id);
    const anita = await asUser(request, USERS.shipperHead);
    const { bookPune, carrierAccepts, refs } = await import('./trips.helpers');
    const second = await bookPune(anita, await refs(anita), { truckType: '32ft SXL' });
    expect((await carrierAccepts(request, second.number, second.offeredTo.id)).status()).toBe(200);
    const { freshTruck } = await import('./field.helpers');
    const truck = await freshTruck(request);
    const vijay = await asUser(request, USERS.carrier);
    const res = await vijay.post(`/carrier/loads/${second.id}/assign`, { truckId: truck.id, driverId: d.id, override: { reason: 'x' } });
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe('DRIVER_BUSY');
  });

  test('driveToDelivery helper covers the happy path end to end', async ({ request }) => {
    const d = await freshDriver(request);
    const trip = await tripFor(request, d.id, { lr: true });
    await driveToDelivery(d.app, trip.id);
    const anita = await asUser(request, USERS.shipperHead);
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('DELIVERED');
  });
});
