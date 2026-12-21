import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, apiLogin, asUser } from './helpers';
import { refs, shipperHead } from './trips.helpers';
import { assignedTrip, deliveredByCarrier, freshFleet } from './lr.helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** The driver of a fresh fleet gets an app login and signs in with the phone number. */
async function driverClient(request: APIRequestContext, driverId: string) {
  const vijay = await asUser(request, USERS.carrier);
  const inv = await vijay.post(`/carrier/drivers/${driverId}/invite`);
  expect(inv.status(), await inv.text()).toBe(201);
  const { invitePath, phone } = await inv.json();
  expect((await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: 'Driver@1234' } })).status()).toBe(200);
  const login = await request.post(`${API_URL}/auth/login`, { data: { phone, password: 'Driver@1234' } });
  const headers = { Authorization: `Bearer ${(await login.json()).token}` };
  return {
    get: (p: string) => request.get(`${API_URL}${p}`, { headers }),
    multipart: (p: string, multipart: Record<string, unknown>) => request.post(`${API_URL}${p}`, { headers, multipart: multipart as never }),
  };
}

/** DELETE with a JSON body (asUser().delete has none). */
async function del(request: APIRequestContext, user: { email: string; password: string }, path: string, data?: unknown) {
  const token = await apiLogin(request, user);
  return request.delete(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${token}` }, data });
}

async function setup(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await assignedTrip(request, anita, await refs(anita));
  return { trip, driver: await driverClient(request, trip.driver.id) };
}

test.describe('Driver money: carrier rules (API)', () => {
  test('a traffic manager adds an expense: it waits; the owner adds one: approved at once; the adder cannot decide their own', async ({ request }) => {
    const { trip } = await setup(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const vijay = await asUser(request, USERS.carrier);
    const suresh = await asUser(request, USERS.carrierAccounts);
    const mine = await divya.post(`/carrier/loads/${trip.id}/expenses`, { type: 'TOLL', amount: 300 });
    expect(mine.status(), await mine.text()).toBe(201);
    const pending = await mine.json();
    expect(pending.status).toBe('PENDING');
    expect((await (await vijay.post(`/carrier/loads/${trip.id}/expenses`, { type: 'FOOD', amount: 100 })).json()).status).toBe('APPROVED');
    let s = (await (await vijay.get(`/carrier/loads/${trip.id}/settlement`)).json()).settlement;
    expect(s.expenseTotal).toBe(100); // only the approved one counts
    // The traffic manager is not an approver at all; accounts (a different person) decides.
    expect((await divya.post(`/carrier/driver-expenses/${pending.id}/decide`, { approve: true })).status()).toBe(403);
    expect((await suresh.post(`/carrier/driver-expenses/${pending.id}/decide`, { approve: true })).status()).toBe(200);
    s = (await (await vijay.get(`/carrier/loads/${trip.id}/settlement`)).json()).settlement;
    expect(s.expenseTotal).toBe(400);
  });

  test('removing an expense: own pending one is free; a driver-added or approved one needs the owner or accounts and a reason', async ({ request }) => {
    const { trip, driver } = await setup(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const vijay = await asUser(request, USERS.carrier);
    const own = await (await divya.post(`/carrier/loads/${trip.id}/expenses`, { type: 'TOLL', amount: 50 })).json();
    expect((await del(request, USERS.carrierTraffic, `/carrier/driver-expenses/${own.id}`)).status()).toBe(200);

    const add = await driver.multipart(`/driver/trips/${trip.id}/expenses`, { type: 'DIESEL', amount: '700', receipt: { name: 'r.png', mimeType: 'image/png', buffer: PNG } });
    expect(add.status(), await add.text()).toBe(201);
    const driverExp = (await add.json()).expense.id as string;
    expect((await del(request, USERS.carrierTraffic, `/carrier/driver-expenses/${driverExp}`)).status()).toBe(403);
    expect((await del(request, USERS.carrier, `/carrier/driver-expenses/${driverExp}`)).status()).toBe(400); // reason needed
    expect((await del(request, USERS.carrier, `/carrier/driver-expenses/${driverExp}`, { reason: 'Duplicate bill' })).status()).toBe(200);
    const note = (await (await driver.get('/notifications')).json()).notifications as { title: string }[];
    expect(note.some((n) => /removed/.test(n.title))).toBe(true);

    const ok = await (await vijay.post(`/carrier/loads/${trip.id}/expenses`, { type: 'FOOD', amount: 80 })).json();
    expect((await del(request, USERS.carrierTraffic, `/carrier/driver-expenses/${ok.id}`)).status()).toBe(403);
  });

  test('settling by UPI needs a verified UPI ID; cash is fine', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${trip.id}/settlement/allowance`, { amount: 1000, reason: 'test pay' })).status()).toBe(200);
    const upi = await vijay.post(`/carrier/loads/${trip.id}/settle`, { mode: 'UPI', reference: 'UTR123456' });
    expect(upi.status(), await upi.text()).toBe(400);
    expect((await upi.json()).error.fields.mode).toMatch(/verified UPI/);
    expect((await vijay.post(`/carrier/loads/${trip.id}/settle`, { mode: 'CASH' })).status()).toBe(200);
  });

  test('uploads are checked by their bytes and served as downloads; the history range is capped', async ({ request }) => {
    const { trip, driver } = await setup(request);
    const fake = await driver.multipart(`/driver/trips/${trip.id}/expenses`, { type: 'TOLL', amount: '50', receipt: { name: 'r.png', mimeType: 'image/png', buffer: Buffer.from('<html><script>alert(1)</script>') } });
    expect(fake.status()).toBe(400);
    const good = await driver.multipart(`/driver/trips/${trip.id}/expenses`, { type: 'TOLL', amount: '50', receipt: { name: 'r.png', mimeType: 'application/octet-stream', buffer: PNG } });
    expect(good.status(), await good.text()).toBe(201);
    const id = (await good.json()).expense.id as string;
    const file = await driver.get(`/driver/expenses/${id}/receipt`);
    expect(file.headers()['content-disposition']).toMatch(/^attachment/);
    expect(file.headers()['x-content-type-options']).toBe('nosniff');
    expect((await driver.get('/driver/history?from=2020-01-01&to=2026-12-01')).status()).toBe(400);
  });

  test('a driver token gets 403 on every /carrier route', async ({ request }) => {
    const f = await freshFleet(request);
    const driver = await driverClient(request, f.driver.id);
    for (const p of ['/carrier/driver-expenses', '/carrier/leaves', '/carrier/drivers', '/carrier/approvals', '/carrier/loads']) {
      expect((await driver.get(p)).status(), p).toBe(403);
    }
  });
});
