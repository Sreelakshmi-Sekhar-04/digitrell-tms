import { API_URL } from '../test-env';
import { expect, test } from '@playwright/test';
import { USERS, asUser, apiLogin } from './helpers';
import { awardedTrip, refs, setPolicy, shipperHead } from './trips.helpers';
import { freshFleet } from './lr.helpers';
import { documentedTrip, driverLogin, driverTrip } from './assistant.docs.helpers';

/** Documents are only for the people on the shipment: other companies and other drivers get nothing. */
test.describe('Document endpoints keep to their own company and driver (API)', () => {
  test('own documents open for each side; the driver LR has no freight', async ({ request }) => {
    const t = await documentedTrip(request);
    const anita = await asUser(request, USERS.shipperHead);
    const vijay = await asUser(request, USERS.carrier);
    for (const [who, base] of [[anita, '/trips'], [vijay, '/carrier/loads']] as const) {
      expect((await who.get(`${base}/${t.id}/lr`)).status()).toBe(200);
      expect((await who.get(`${base}/${t.id}/pod/photo`)).status()).toBe(200);
      const inv = await who.get(`${base}/${t.id}/invoice/print`);
      expect(inv.status()).toBe(200);
      expect(await inv.text()).toContain('INVOICE');
    }
    const mine = (path: string) => request.get(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${t.driver.token}` } });
    const lr = await mine(`/driver/trips/${t.id}/lr`);
    expect(lr.status()).toBe(200);
    const html = await lr.text();
    expect(html).toContain(t.lrNumber);
    expect(html).not.toMatch(/₹|contract rate|quoted rate/); // no money on a driver's LR
    expect(html).not.toMatch(/Invoice value|Invoice no/); // nor the goods invoice number or value
    expect((await mine(`/driver/trips/${t.id}/pod/photo`)).status()).toBe(200);
  });

  test('traffic manager cannot print the invoice; the page is nosniff + CSP-locked', async ({ request }) => {
    const t = await documentedTrip(request);
    const vijay = await asUser(request, USERS.carrier);
    expect((await (await asUser(request, USERS.carrierTraffic)).get(`/carrier/loads/${t.id}/invoice/print`)).status()).toBe(403);
    expect((await (await asUser(request, USERS.carrierAccounts)).get(`/carrier/loads/${t.id}/invoice/print`)).status()).toBe(200);
    const inv = await vijay.get(`/carrier/loads/${t.id}/invoice/print`);
    expect(inv.headers()['x-content-type-options']).toBe('nosniff');
    expect(await inv.text()).toContain('Content-Security-Policy');
  });

  test('a script in the LR remarks comes out escaped, behind the CSP meta', async ({ request }) => {
    const t = await driverTrip(request, await driverLogin(request), 'lr');
    const vijay = await asUser(request, USERS.carrier);
    const re = await vijay.post(`/carrier/loads/${t.id}/lr/reissue`, { reason: 'Remarks fix', remarks: '<script>alert(1)</script>' });
    expect(re.status(), await re.text()).toBe(200);
    const res = await vijay.get(`/carrier/loads/${t.id}/lr`);
    expect(res.headers()['x-content-type-options']).toBe('nosniff');
    const html = await res.text();
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('&lt;script&gt;alert(1)');
    expect(html).toMatch(/<head><meta http-equiv="Content-Security-Policy"/);
  });

  test('a reassigned driver gets 404 for the trip', async ({ request }) => {
    const d = await driverLogin(request);
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: d.truck.id, driverId: d.driver.id })).status()).toBe(200);
    const get = () => request.get(`${API_URL}/driver/trips/${trip.id}`, { headers: { Authorization: `Bearer ${d.token}` } });
    expect((await get()).status()).toBe(200);
    const f = await freshFleet(request);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id })).status()).toBe(200);
    expect((await get()).status()).toBe(404);
  });

  test('another shipper, another carrier and another driver get 404 for every document', async ({ request }) => {
    const t = await documentedTrip(request);
    const other = await driverLogin(request); // a Kaveri driver who is not on this trip
    const odd = await driverTrip(request, other, 'lr');
    expect(odd.id).not.toBe(t.id);
    const bearer = async (u: { email: string; password: string }) => ({ Authorization: `Bearer ${await apiLogin(request, u)}` });
    const get = (path: string, headers: Record<string, string>) => request.get(`${API_URL}${path}`, { headers });
    // The seeded users of the other shipper company and the other carrier company.
    const strangers = [USERS.otherShipper, USERS.otherCarrier].filter(Boolean) as { email: string; password: string }[];
    expect(strangers.length).toBeGreaterThan(0);
    for (const u of strangers) {
      const h = await bearer(u);
      const base = u === USERS.otherCarrier ? '/carrier/loads' : '/trips';
      for (const p of ['lr', 'pod/photo', 'invoice/print']) expect([403, 404], `${u.email} ${p}`).toContain((await get(`${base}/${t.id}/${p}`, h)).status());
    }
    const h = { Authorization: `Bearer ${other.token}` };
    for (const p of ['lr', 'pod/photo']) expect((await get(`/driver/trips/${t.id}/${p}`, h)).status(), `other driver ${p}`).toBe(404);
    // A driver is not a carrier or shipper user: the company endpoints refuse a driver.
    for (const p of [`/carrier/loads/${t.id}/lr`, `/trips/${t.id}/lr`, `/carrier/loads/${t.id}/invoice/print`, `/trips/${t.id}/invoice/print`])
      expect([401, 403, 404], p).toContain((await get(p, { Authorization: `Bearer ${t.driver.token}` })).status());
    // And a company user is not a driver.
    expect([401, 403, 404]).toContain((await get(`/driver/trips/${t.id}/lr`, await bearer(USERS.carrier))).status());
  });
});
