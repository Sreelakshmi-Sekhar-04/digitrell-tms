import { test, expect } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { FIELD_PASSWORD, PNG, freshConsignee, freshDriver, tripFor } from './field.helpers';

// Role-based access for the driver and consignee apps: wrong roles, cross-tenant access, revoked users,
// ID tampering and sensitive fields. Every check is a direct API call (the UI hides nothing the API allows).

test.describe('Portal roles are kept out of the desks', () => {
  test('a driver login reaches only the driver app', async ({ request }) => {
    const d = await freshDriver(request);
    expect((await d.app.get('/driver/me')).status()).toBe(200);
    for (const path of ['/carrier/loads', '/carrier/drivers', '/carrier/trucks', '/carrier/users', '/trips', '/consignees', '/users', '/consignee/me', '/assistant/chat']) {
      const s = (await d.app.get(path)).status();
      expect([401, 403, 404], `${path} -> ${s}`).toContain(s);
      expect(s, path).not.toBe(200);
    }
    // Cannot act as the desk on its own trip.
    const trip = await tripFor(request, d.id, { lr: true });
    expect((await d.app.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' })).status()).toBe(403);
    expect((await d.app.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: 1, damagedQty: 0 })).status()).toBe(403);
  });

  test('a consignee login reaches only the consignee app', async ({ request }) => {
    const c = await freshConsignee(request, { login: true });
    expect((await c.app!.get('/consignee/me')).status()).toBe(200);
    for (const path of ['/trips', '/consignees', '/users', '/addresses', '/carriers', '/insights/home', '/driver/me', '/carrier/loads']) {
      const s = (await c.app!.get(path)).status();
      expect(s, `${path} -> ${s}`).toBeGreaterThanOrEqual(401);
    }
    expect((await c.app!.post('/bookings', {})).status()).toBe(403);
    expect((await c.app!.post('/consignees', { name: 'Self', mobile: '9876500000' })).status()).toBe(403);
  });

  test('desk users cannot use the portal APIs', async ({ request }) => {
    for (const u of [USERS.shipperHead, USERS.carrier, USERS.carrierTraffic]) {
      const client = await asUser(request, u);
      expect((await client.get('/driver/me')).status(), u.email).toBe(403);
      expect((await client.get('/consignee/me')).status(), u.email).toBe(403);
    }
  });

  test('permissions inside a company: accounts cannot run trips or manage driver logins', async ({ request }) => {
    const d = await freshDriver(request);
    const suresh = await asUser(request, USERS.carrierAccounts);
    expect((await suresh.post(`/carrier/drivers/${d.id}/login/revoke`)).status()).toBe(403);
    expect((await suresh.post(`/carrier/drivers/${d.id}/login`, { email: 'x@kaveri.test' })).status()).toBe(403);
    const trip = await tripFor(request, d.id, { lr: true });
    expect((await suresh.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' })).status()).toBe(403);
  });

  test('the session carries the permission list, and portal users never appear in the user screens', async ({ request }) => {
    const d = await freshDriver(request);
    const me = await (await d.app.get('/auth/me')).json();
    expect(me.user.permissions).toEqual(expect.arrayContaining(['driver.view_assigned_trips', 'driver.update_assigned_trip', 'trip.report_exception', 'pod.upload']));
    expect(me.user.permissions).not.toContain('trip.view');

    const vijay = await asUser(request, USERS.carrier);
    const users = JSON.stringify(await (await vijay.get('/carrier/users')).json());
    expect(users).not.toContain(d.email);

    const c = await freshConsignee(request, { login: true });
    const anita = await asUser(request, USERS.shipperHead);
    expect(JSON.stringify(await (await anita.get('/users')).json())).not.toContain(c.email!);
  });
});

test.describe('Cross-tenant and ID tampering', () => {
  test("another carrier cannot read this carrier's driver reports or manage its driver logins", async ({ request }) => {
    const d = await freshDriver(request);
    const trip = await tripFor(request, d.id, { lr: true });
    await d.app.post(`/driver/trips/${trip.id}/acknowledge`);
    const rep = await d.app.form(`/driver/trips/${trip.id}/reports`, { kind: 'DELAY', description: 'Traffic at the toll' }, PNG);
    const reportId = (await rep.json()).reportId as string;

    const arjun = await asUser(request, USERS.otherCarrier);
    expect((await arjun.get(`/carrier/loads/${trip.id}/driver-reports/${reportId}/file`)).status()).toBe(404);
    expect((await arjun.post(`/carrier/driver-reports/${reportId}/acknowledge`)).status()).toBe(404);
    expect((await arjun.post(`/carrier/drivers/${d.id}/login/revoke`)).status()).toBe(404);

    const meera = await asUser(request, USERS.otherShipper);
    expect((await meera.get(`/trips/${trip.id}/driver-reports/${reportId}/file`)).status()).toBe(404);
    expect((await meera.put(`/trips/${trip.id}/consignee`, { consigneeId: null, reason: 'x' })).status()).toBe(404);
  });

  test('a driver cannot reach another trip by changing ids', async ({ request }) => {
    const a = await freshDriver(request);
    const b = await freshDriver(request);
    const ta = await tripFor(request, a.id, { lr: true });
    const tb = await tripFor(request, b.id, { lr: true });
    await b.app.post(`/driver/trips/${tb.id}/acknowledge`);
    const rep = await b.app.form(`/driver/trips/${tb.id}/reports`, { kind: 'OTHER', description: 'Mine' });
    const reportId = (await rep.json()).reportId as string;

    expect((await a.app.post(`/driver/trips/${tb.id}/acknowledge`)).status()).toBe(404);
    expect((await a.app.post(`/driver/trips/${tb.id}/steps`, { step: 'REACHED_PICKUP' })).status()).toBe(404);
    expect((await a.app.post(`/driver/trips/${tb.id}/delivered`, { goodQty: 1, damagedQty: 0 })).status()).toBe(404);
    expect((await a.app.form(`/driver/trips/${tb.id}/pod`, {}, PNG)).status()).toBe(404);
    expect((await a.app.form(`/driver/trips/${tb.id}/reports`, { kind: 'OTHER', description: 'x' })).status()).toBe(404);
    // B's report through A's own trip id.
    expect((await a.app.get(`/driver/trips/${ta.id}/reports/${reportId}/file`)).status()).toBe(404);
  });

  test('a consignee cannot reach another shipment by changing ids', async ({ request }) => {
    const a = await freshConsignee(request, { login: true });
    const b = await freshConsignee(request, { login: true });
    const d = await freshDriver(request);
    const tb = await tripFor(request, d.id, { consigneeId: b.id, lr: true });
    for (const [method, path] of [
      ['get', `/consignee/shipments/${tb.id}`],
      ['post', `/consignee/shipments/${tb.id}/ready`],
      ['post', `/consignee/shipments/${tb.id}/confirm`],
    ] as const) {
      const res = method === 'get' ? await a.app!.get(path) : await a.app!.post(path, { receivedQty: 1, decision: 'ACCEPTED' });
      expect(res.status(), path).toBe(404);
    }
    expect((await a.app!.form(`/consignee/shipments/${tb.id}/photos`, {}, PNG)).status()).toBe(404);
  });
});

test.describe('Deactivated and revoked users lose access at once', () => {
  test('revoking a driver login, or deactivating the driver, ends the session immediately', async ({ request }) => {
    const d = await freshDriver(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await d.app.get('/driver/trips')).status()).toBe(200);
    expect((await divya.post(`/carrier/drivers/${d.id}/login/revoke`)).status()).toBe(200);
    expect((await d.app.get('/driver/trips')).status()).toBe(401);
    const login = await request.post(`${API_URL}/auth/login`, { data: { email: d.email, password: FIELD_PASSWORD } });
    expect(login.status()).toBe(401);

    const e = await freshDriver(request);
    expect((await divya.patch(`/carrier/drivers/${e.id}`, { isActive: false })).status()).toBe(200);
    expect((await e.app.get('/driver/trips')).status()).toBe(401);
  });

  test('revoking a consignee login ends the session immediately', async ({ request }) => {
    const c = await freshConsignee(request, { login: true });
    const anita = await asUser(request, USERS.shipperHead);
    expect((await anita.post(`/consignees/${c.id}/login/revoke`)).status()).toBe(200);
    expect((await c.app!.get('/consignee/shipments')).status()).toBe(401);
  });

  test('seeded inactive driver and consignee logins cannot sign in', async ({ request }) => {
    for (const email of ['selvam@kaveri.test', 'former@receiver.test']) {
      const res = await request.post(`${API_URL}/auth/login`, { data: { email, password: email.startsWith('selvam') ? 'Driver@123' : 'Consignee@123' } });
      expect(res.status(), email).toBe(401);
    }
  });
});
