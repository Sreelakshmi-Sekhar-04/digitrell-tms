import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { awardedTrip, refs, shipperHead } from './trips.helpers';
import { freshFleet } from './lr.helpers';
import { db, joinApp, removeLogin } from './driver.notify.helpers';

/** The DRIVER_ASSIGNED notices a driver's session sees, as trip ids. */
const assignedNotices = async (request: APIRequestContext, token: string) => {
  const res = await request.get(`${API_URL}/notifications`, { headers: { Authorization: `Bearer ${token}` } });
  const list = (await res.json()).notifications as { kind: string; tripId: string; title: string }[];
  return list.filter((n) => n.kind === 'DRIVER_ASSIGNED');
};

/** A trip awarded to Kaveri and assigned to this driver (on a fresh truck). */
async function assignTo(request: APIRequestContext, driverId: string) {
  const anita = await shipperHead(request);
  const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
  const { truck, driver } = await freshFleet(request);
  const vijay = await asUser(request, USERS.carrier);
  const res = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: truck.id, driverId: driver.id });
  expect(res.status(), await res.text()).toBe(200);
  // Moved to the driver under test directly: two trips on the same day cannot both be assigned through the API.
  db(`await p.trip.update({where:{id:'${trip.id}'},data:{driverId:'${driverId}'}})`);
  return { ...trip, truckNumber: truck.number };
}

test.describe('Driver assignment notices on first join (API)', () => {
  test('a driver with no login gets the open trips on joining: not delivered, cancelled or another driver’s; not again on a reset', async ({ request }) => {
    const { driver, truck } = await freshFleet(request);
    removeLogin(driver.id);
    const anita = await shipperHead(request);
    const open = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${open.id}/assign`, { truckId: truck.id, driverId: driver.id })).status()).toBe(200);

    const delivered = await assignTo(request, driver.id);
    db(`await p.trip.update({where:{id:'${delivered.id}'},data:{status:'DELIVERED',deliveredAt:new Date()}})`);
    const cancelled = await assignTo(request, driver.id);
    db(`await p.trip.update({where:{id:'${cancelled.id}'},data:{status:'CANCELLED'}})`);
    const other = await freshFleet(request);
    await assignTo(request, other.driver.id);

    const token = await joinApp(request, driver.id);
    const got = await assignedNotices(request, token);
    expect(got.map((n) => n.tripId)).toEqual([open.id]);
    expect(got[0]!.title).toContain(`${open.number} assigned:`);

    // A password reset adds none, even with the notice gone.
    db(`await p.notification.deleteMany({where:{kind:'DRIVER_ASSIGNED',tripId:'${open.id}'}})`);
    const again = await joinApp(request, driver.id, 'Driver@5678');
    expect(await assignedNotices(request, again)).toEqual([]);
  });

  test('the chat’s invite never resets the password of a driver who has joined; the drawer’s reset still does', async ({ request }) => {
    const { driver } = await freshFleet(request);
    const vijay = await asUser(request, USERS.carrier);
    const url = `/carrier/drivers/${driver.id}/invite`;
    expect((await vijay.post(url, { onlyIfNotJoined: true })).status()).toBe(201); // not joined yet
    await joinApp(request, driver.id);
    const stale = await vijay.post(url, { onlyIfNotJoined: true });
    expect(stale.status()).toBe(409);
    expect((await stale.json()).error.message).toBe(`${driver.name} is already on the app.`);
    expect(db(`const u=await p.user.findUnique({where:{driverId:'${driver.id}'}});console.log(String(u.inviteToken===null))`)).toBe('true');
    const reset = await vijay.post(url);
    expect(reset.status()).toBe(201);
    expect((await reset.json()).hadLogin).toBe(true);
  });

  test('listing trips while a trip is being assigned gives one notice; taken off and put back tells the driver again', async ({ request }) => {
    const { driver, truck } = await freshFleet(request);
    const token = await joinApp(request, driver.id);
    const headers = { Authorization: `Bearer ${token}` };
    const anita = await shipperHead(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    const assign = (driverId: string) => vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: truck.id, driverId });
    let done = false;
    const [res] = await Promise.all([
      assign(driver.id).finally(() => (done = true)),
      (async () => {
        while (!done) await Promise.all([1, 2, 3].map(() => request.get(`${API_URL}/driver/trips`, { headers })));
      })(),
    ]);
    expect(res.status(), await res.text()).toBe(200);
    await request.get(`${API_URL}/driver/trips`, { headers });
    expect(await assignedNotices(request, token)).toHaveLength(1);

    const other = await freshFleet(request);
    expect((await assign(other.driver.id)).status()).toBe(200);
    expect((await assign(driver.id)).status()).toBe(200);
    await request.get(`${API_URL}/driver/trips`, { headers });
    expect(await assignedNotices(request, token)).toHaveLength(2);
  });

  test('an invited driver already has the notice: joining does not repeat it', async ({ request }) => {
    const { driver, truck } = await freshFleet(request);
    const anita = await shipperHead(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: truck.id, driverId: driver.id })).status()).toBe(200);
    const token = await joinApp(request, driver.id);
    expect((await assignedNotices(request, token)).map((n) => n.tripId)).toEqual([trip.id]);
  });
});
