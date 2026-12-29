import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { awardedTrip, refs, setPolicy, shipperHead } from './trips.helpers';
import { freshFleet } from './lr.helpers';

type Cal = { month: string; trips: { id: string; number: string; from: string; to: string; late: boolean }[]; leaves: { status: string; from: string; to: string }[] };

/** A fresh Kaveri driver with a login (invite, password, phone sign-in). */
async function driverApp(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const f = await freshFleet(request);
  const inv = await vijay.post(`/carrier/drivers/${f.driver.id}/invite`);
  expect(inv.status(), await inv.text()).toBe(201);
  const { invitePath, phone } = await inv.json();
  const acc = await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: 'Driver@1234' } });
  expect(acc.status(), await acc.text()).toBe(200);
  const res = await request.post(`${API_URL}/auth/login`, { data: { phone, password: 'Driver@1234' } });
  const headers = { Authorization: `Bearer ${(await res.json()).token}` };
  return {
    ...f,
    get: (p: string) => request.get(`${API_URL}${p}`, { headers }),
    post: (p: string, data?: unknown) => request.post(`${API_URL}${p}`, { headers, data }),
  };
}

test.describe('Driver calendar (API)', () => {
  test('a driver sees only their own assigned days and leave; a bad month is refused', async ({ request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const d1 = await driverApp(request);
    const d2 = await driverApp(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: d1.truck.id, driverId: d1.driver.id })).status()).toBe(200);

    const pickup = ((await (await d1.get(`/driver/trips/${trip.id}`)).json()).trip.pickupDate as string).slice(0, 10);
    const month = pickup.slice(0, 7);
    const mine = (await (await d1.get(`/driver/calendar?month=${month}`)).json()) as Cal;
    expect(mine.month).toBe(month);
    expect(mine.trips).toHaveLength(1);
    expect(mine.trips[0]).toMatchObject({ id: trip.id, number: trip.number, from: pickup });
    expect(JSON.stringify(mine)).not.toMatch(/rate|amount|invoice|budget|margin|quote|carrierId/i);

    // Another driver of the same carrier sees nothing of it.
    const theirs = (await (await d2.get(`/driver/calendar?month=${month}`)).json()) as Cal;
    expect(theirs.trips).toEqual([]);

    // A requested leave shows as PENDING in its month, own only.
    const lv = await d1.post('/driver/leaves', { from: pickup, to: pickup, reason: 'Family function' });
    expect(lv.status(), await lv.text()).toBe(201);
    const after = (await (await d1.get(`/driver/calendar?month=${month}`)).json()) as Cal;
    expect(after.leaves).toHaveLength(1);
    expect(after.leaves[0]).toMatchObject({ status: 'PENDING', from: pickup, to: pickup });
    expect(((await (await d2.get(`/driver/calendar?month=${month}`)).json()) as Cal).leaves).toEqual([]);

    expect(mine.trips[0].to).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(mine.trips[0].late).toBe(false);

    expect((await d1.get('/driver/calendar?month=2026-13')).status()).toBe(400);
    expect((await d1.get('/driver/calendar?month=soon')).status()).toBe(400);
    // Not for carrier or shipper logins.
    expect([401, 403]).toContain((await vijay.get('/driver/calendar?month=2026-12')).status());
  });
});
