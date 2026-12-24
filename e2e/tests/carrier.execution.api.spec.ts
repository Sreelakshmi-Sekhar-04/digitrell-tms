import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, apiLogin, asUser, uniq } from './helpers';
import { awardedTrip, bookPune, refs, shipperHead } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const validDocs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };
const truckNo = () => `TN${String(10 + Math.floor(Math.random() * 89))}ZY${String(1000 + Math.floor(Math.random() * 8999))}`;
const mobile = () => `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const licence = () => `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`;

/** Fresh truck and driver per test (shared seed trucks stay "busy" once assigned, which would couple tests). */
async function truck(c: Client, over: Record<string, unknown> = {}) {
  const res = await c.post('/carrier/trucks', { number: truckNo(), truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, ...validDocs, ...over });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).truck as { id: string; number: string };
}
async function driver(c: Client, over: Record<string, unknown> = {}) {
  const res = await c.post('/carrier/drivers', { name: `Exec Driver ${uniq()}`, phone: mobile(), licenceNumber: licence(), licenceClass: 'HGV', licenceExpiry: day(700), ...over });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).driver as { id: string; name: string };
}
/** A Pune → Hyderabad load awarded to Kaveri (₹38,500) and waiting for a truck. */
async function wonLoad(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
  return { anita, trip };
}
const detail = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load;
const shipperTrip = async (c: Client, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;

test.describe('Carrier execution API: assign truck and driver', () => {
  test('assign → Truck assigned / waiting for the LR; the form lists trucks and drivers with status and note', async ({ request }) => {
    const { anita, trip } = await wonLoad(request);
    const vijay = await asUser(request, USERS.carrier);
    const t = await truck(vijay);
    const d = await driver(vijay);

    const before = await detail(vijay, trip.id);
    expect(before.panel).toBe('won');
    const opts = before.execution.assignment;
    const row = opts.trucks.find((x: { id: string }) => x.id === t.id);
    expect(row).toMatchObject({ matchesType: true, status: 'READY' });
    expect(row.note).toBeTruthy();
    expect(opts.drivers.find((x: { id: string }) => x.id === d.id)).toMatchObject({ status: 'FREE', note: 'Licence valid' });
    expect(opts.trucks.some((x: { status: string }) => x.status === 'BLOCKED')).toBe(true); // seeded TN11CC9087 has an expired permit
    expect(opts.drivers.some((x: { status: string }) => x.status === 'BLOCKED')).toBe(true); // seeded Selvam P: licence expired
    expect(before.execution.lr).toBeNull();

    const eta = new Date(Date.now() + 6 * 3600_000).toISOString();
    const res = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id, pickupEta: eta });
    expect(res.status(), await res.text()).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ewbVehicleUpdateNeeded: [] }); // no e-way bill yet, so none to update
    const after = await detail(vijay, trip.id);
    expect(after).toMatchObject({ panel: 'assigned', label: 'Truck assigned', nextStep: 'Issue the LR', tone: 'action', group: 'action' });
    expect(after.execution).toMatchObject({ lr: null, truckNumber: expect.any(String) });
    expect((await shipperTrip(anita, trip.id)).status).toBe('TRUCK_CONFIRMED');
  });

  test('wrong state: not awarded yet, and after the carrier issues the LR', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const vijay = await asUser(request, USERS.carrier);
    const t = await truck(vijay);
    const d = await driver(vijay);
    const offered = await bookPune(anita, r); // Kaveri holds the offer; nothing awarded
    const early = await vijay.post(`/carrier/loads/${offered.id}/assign`, { truckId: t.id, driverId: d.id });
    expect(early.status()).toBe(409);
    expect((await early.json()).error.code).toBe('WRONG_STATE');

    const { anita: head, trip } = await wonLoad(request);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(200);
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(200);
    const late = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id });
    expect(late.status()).toBe(409);
    expect((await late.json()).error.code).toBe('WRONG_STATE');
  });

  test('validation and roles: ids required, accounts and shippers cannot assign', async ({ request }) => {
    const { trip } = await wonLoad(request);
    const vijay = await asUser(request, USERS.carrier);
    const bad = await vijay.post(`/carrier/loads/${trip.id}/assign`, {});
    expect(bad.status()).toBe(400);
    expect(Object.keys((await bad.json()).error.fields).sort()).toEqual(['driverId', 'truckId']);
    const t = await truck(vijay);
    const d = await driver(vijay);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: 'nope', driverId: d.id })).status()).toBe(400);
    const suresh = await asUser(request, USERS.carrierAccounts);
    expect((await suresh.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(403);
    expect((await suresh.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(403);
    const anita = await shipperHead(request);
    expect((await anita.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(403);
    const arjun = await asUser(request, USERS.otherCarrier);
    expect((await arjun.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(404); // not their load
  });

  test('compliance: each block is 409 COMPLIANCE_BLOCKED; only the owner can override, with a reason', async ({ request }) => {
    const { trip } = await wonLoad(request);
    const vijay = await asUser(request, USERS.carrier);
    const divya = await asUser(request, USERS.carrierTraffic);
    const goodTruck = await truck(vijay);
    const goodDriver = await driver(vijay);
    const cases: [string, { truckId: string; driverId: string }, RegExp][] = [
      ['expired truck paper', { truckId: (await truck(vijay, { pucExpiry: day(-3) })).id, driverId: goodDriver.id }, /PUC expired/i],
      ['expired licence', { truckId: goodTruck.id, driverId: (await driver(vijay, { licenceExpiry: day(-10) })).id }, /licence expired/],
      ['LGV driver on a 32ft SXL truck', { truckId: goodTruck.id, driverId: (await driver(vijay, { licenceClass: 'LGV' })).id }, /LGV licence does not cover a 32ft SXL truck/],
      ['truck type mismatch', { truckId: (await truck(vijay, { truckType: '32ft MXL', capacityKg: 18000 })).id, driverId: goodDriver.id }, /32ft MXL; the shipment needs 32ft SXL/],
    ];
    for (const [label, ids, issue] of cases) {
      const res = await vijay.post(`/carrier/loads/${trip.id}/assign`, ids);
      expect(res.status(), label).toBe(409);
      const { error } = await res.json();
      expect(error.code, label).toBe('COMPLIANCE_BLOCKED');
      expect(error.message, label).toMatch(issue);
      // A traffic manager cannot override; an override without a reason is refused; the owner with a reason succeeds.
      expect((await divya.post(`/carrier/loads/${trip.id}/assign`, { ...ids, override: { reason: 'Urgent' } })).status(), label).toBe(403);
    }
    const noReason = await vijay.post(`/carrier/loads/${trip.id}/assign`, { ...cases[0][1], override: {} });
    expect(noReason.status()).toBe(400);
    expect((await noReason.json()).error.fields.override).toBeTruthy();
    expect((await detail(vijay, trip.id)).panel).toBe('won'); // nothing changed by the refusals
    const ok = await vijay.post(`/carrier/loads/${trip.id}/assign`, { ...cases[0][1], override: { reason: 'PUC renewal is booked for tomorrow' } });
    expect(ok.status(), await ok.text()).toBe(200);
    expect(await detail(vijay, trip.id)).toMatchObject({ panel: 'assigned', label: 'Truck assigned' });
  });

  test('busy truck or driver on another load: TRUCK_BUSY / DRIVER_BUSY; re-assigning the same load is allowed until the LR', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const t1 = await truck(vijay);
    const t2 = await truck(vijay);
    const d1 = await driver(vijay);
    const d2 = await driver(vijay);
    const a = await wonLoad(request);
    const b = await wonLoad(request);
    expect((await vijay.post(`/carrier/loads/${a.trip.id}/assign`, { truckId: t1.id, driverId: d1.id })).status()).toBe(200);

    const truckBusy = await vijay.post(`/carrier/loads/${b.trip.id}/assign`, { truckId: t1.id, driverId: d2.id });
    expect(truckBusy.status()).toBe(409);
    expect((await truckBusy.json()).error.code).toBe('TRUCK_BUSY');
    const driverBusy = await vijay.post(`/carrier/loads/${b.trip.id}/assign`, { truckId: t2.id, driverId: d1.id });
    expect(driverBusy.status()).toBe(409);
    expect((await driverBusy.json()).error.code).toBe('DRIVER_BUSY');

    // Change load A to the second pair (allowed: no LR yet); the first pair is free again for load B.
    expect((await vijay.post(`/carrier/loads/${a.trip.id}/assign`, { truckId: t2.id, driverId: d2.id })).status()).toBe(200);
    expect((await vijay.post(`/carrier/loads/${b.trip.id}/assign`, { truckId: t1.id, driverId: d1.id })).status()).toBe(200);
    // Same pair again on the same load is not "busy with itself".
    expect((await vijay.post(`/carrier/loads/${a.trip.id}/assign`, { truckId: t2.id, driverId: d2.id })).status()).toBe(200);
    const opts = (await detail(vijay, a.trip.id)).execution.assignment;
    expect(opts.trucks.find((x: { id: string }) => x.id === t1.id).status).toBe('ON_TRIP');
    expect(opts.drivers.find((x: { id: string }) => x.id === d1.id).status).toBe('ON_TRIP');
  });
});

test.describe('Carrier execution API: the carrier issues the LR', () => {
  test('LR is 404 until the carrier issues it (owner or traffic only); then Ready for pickup, readable by the owning carrier and the shipper, not by others', async ({ request }) => {
    const { anita, trip } = await wonLoad(request);
    const vijay = await asUser(request, USERS.carrier);
    const early = await vijay.post(`/carrier/loads/${trip.id}/lr`, {});
    expect(early.status()).toBe(409); // not assigned yet
    await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: (await truck(vijay)).id, driverId: (await driver(vijay)).id });

    const token = await apiLogin(request, USERS.carrierTraffic);
    const lrUrl = `${API_URL}/carrier/loads/${trip.id}/lr`;
    expect((await request.get(lrUrl, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(404); // no LR yet
    const acc = await asUser(request, USERS.carrierAccounts);
    expect((await acc.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(403);
    expect((await shipperTrip(anita, trip.id)).status).toBe('TRUCK_CONFIRMED'); // the refusals changed nothing

    const issued = await vijay.post(`/carrier/loads/${trip.id}/lr`, {}); // no invoice on this booking, so no e-way bill is required
    expect(issued.status(), await issued.text()).toBe(200);
    const { lrNumber } = await issued.json();
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(409); // already issued

    const d = await detail(vijay, trip.id);
    expect(d).toMatchObject({ panel: 'ready', label: 'Ready for pickup', group: 'transit' });
    expect(d.execution.lr).toMatchObject({ number: lrNumber, ewayBills: [] });

    const html = await request.get(lrUrl, { headers: { Authorization: `Bearer ${token}` } });
    expect(html.status()).toBe(200);
    expect(html.headers()['content-type']).toContain('text/html');
    expect(await html.text()).toContain(lrNumber);
    const shipperToken = await apiLogin(request, USERS.shipperHead);
    expect((await request.get(`${API_URL}/trips/${trip.id}/lr`, { headers: { Authorization: `Bearer ${shipperToken}` } })).status()).toBe(200);
    const other = await apiLogin(request, USERS.otherCarrier);
    expect((await request.get(lrUrl, { headers: { Authorization: `Bearer ${other}` } })).status()).toBe(404);
  });

  test('carrier profile no longer carries an LR series', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const { profile } = await (await vijay.get('/carrier/profile')).json();
    expect(profile).not.toHaveProperty('lrSeries');
    const res = await vijay.put('/carrier/profile', { lrPrefix: 'KV' });
    expect(res.status(), await res.text()).toBeLessThan(500);
    expect((await (await vijay.get('/carrier/profile')).json()).profile).not.toHaveProperty('lrSeries');
  });

  test('quick-add support: options endpoint is role-checked; duplicate truck number and licence return field errors', async ({ request }) => {
    const { trip } = await wonLoad(request);
    const vijay = await asUser(request, USERS.carrier);
    const t = await truck(vijay);
    const d = await driver(vijay);
    const opts = await vijay.get(`/carrier/loads/${trip.id}/assignment-options`);
    expect(opts.status(), await opts.text()).toBe(200);
    const body = (await opts.json()).assignment;
    expect(body.trucks.find((x: { id: string }) => x.id === t.id)).toMatchObject({ matchesType: true, status: 'READY' });
    expect(body.drivers.find((x: { id: string }) => x.id === d.id)).toMatchObject({ status: 'FREE' });
    expect((await (await asUser(request, USERS.carrierAccounts)).get(`/carrier/loads/${trip.id}/assignment-options`)).status()).toBe(403);
    expect((await (await asUser(request, USERS.otherCarrier)).get(`/carrier/loads/${trip.id}/assignment-options`)).status()).toBe(404);

    const dupTruck = await vijay.post('/carrier/trucks', { number: t.number, truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, ...validDocs });
    expect(dupTruck.status()).toBe(409);
    expect((await dupTruck.json()).error.fields.number).toBeTruthy();
    const dupLicence = await vijay.post('/carrier/drivers', { name: 'Dup Licence', phone: mobile(), licenceNumber: (await (await vijay.get('/carrier/drivers')).json()).drivers.find((x: { id: string }) => x.id === d.id).licenceNumber, licenceClass: 'HGV', licenceExpiry: day(700) });
    expect(dupLicence.status()).toBe(409);
    expect((await dupLicence.json()).error.fields.licenceNumber).toBeTruthy();
  });

  test('a stale page cannot assign a deactivated truck or driver', async ({ request }) => {
    const { trip } = await wonLoad(request);
    const vijay = await asUser(request, USERS.carrier);
    const t = await truck(vijay);
    const d = await driver(vijay);
    expect((await vijay.patch(`/carrier/trucks/${t.id}`, { isActive: false })).status()).toBe(200);
    const noTruck = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id });
    expect(noTruck.status()).toBe(400);
    expect((await noTruck.json()).error.fields.truckId).toBeTruthy();
    const t2 = await truck(vijay);
    expect((await vijay.patch(`/carrier/drivers/${d.id}`, { isActive: false })).status()).toBe(200);
    const noDriver = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: t2.id, driverId: d.id });
    expect(noDriver.status()).toBe(400);
    expect((await noDriver.json()).error.fields.driverId).toBeTruthy();
    expect((await detail(vijay, trip.id)).panel).toBe('won');
  });

  test('the same truck or driver assigned to two loads at once: exactly one succeeds, the other is TRUCK_BUSY / DRIVER_BUSY', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const a = await wonLoad(request);
    const b = await wonLoad(request);
    const t = await truck(vijay);
    const d = await driver(vijay);
    const race = async (x: { truckId: string; driverId: string }, y: { truckId: string; driverId: string }) => {
      const [r1, r2] = await Promise.all([
        vijay.post(`/carrier/loads/${a.trip.id}/assign`, x),
        vijay.post(`/carrier/loads/${b.trip.id}/assign`, y),
      ]);
      return [r1, r2];
    };
    // Same truck, different drivers.
    const d2 = await driver(vijay);
    const same = await race({ truckId: t.id, driverId: d.id }, { truckId: t.id, driverId: d2.id });
    expect(same.map((r) => r.status()).sort()).toEqual([200, 409]);
    const loser = same.find((r) => r.status() === 409)!;
    expect((await loser.json()).error.code).toBe('TRUCK_BUSY');
    // Same driver, different trucks: a third load, since one of the first two now has the truck.
    const c = await wonLoad(request);
    const e = await wonLoad(request);
    const t3 = await truck(vijay);
    const t4 = await truck(vijay);
    const d3 = await driver(vijay);
    const [r1, r2] = await Promise.all([
      vijay.post(`/carrier/loads/${c.trip.id}/assign`, { truckId: t3.id, driverId: d3.id }),
      vijay.post(`/carrier/loads/${e.trip.id}/assign`, { truckId: t4.id, driverId: d3.id }),
    ]);
    expect([r1.status(), r2.status()].sort()).toEqual([200, 409]);
    expect((await (r1.status() === 409 ? r1 : r2).json()).error.code).toBe('DRIVER_BUSY');
  });
});
