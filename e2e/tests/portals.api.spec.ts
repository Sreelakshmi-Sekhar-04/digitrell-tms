import { expect, test } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, uniq } from './helpers';
import { refs, book } from './trips.helpers';
import { freshFleet } from './lr.helpers';
import {
  PORTAL,
  acceptInvite,
  consigneeId,
  driveToDrop,
  driverWithApp,
  expectNoConfidential,
  portalClient,
  portalTrip,
} from './portals.helpers';

const code = async (res: { json(): Promise<any> }) => (await res.json()).error.code;

test.describe('Driver portal API', () => {
  test('driver runs the whole trip: steps in order, problem report, delivery, POD; shipper and carrier see it', async ({ request }) => {
    const { trip, driver, anita, vijay, lrNumber } = await portalTrip(request);
    const app = driver.app;

    // Home and lists show only the assigned trip, with the next step.
    const home = await (await app.get('/driver/home')).json();
    expect(home.upcoming.map((t: any) => t.id)).toContain(trip.id);
    expectNoConfidential(home);
    const detail = (await (await app.get(`/driver/trips/${trip.id}`)).json()).trip;
    expect(detail).toMatchObject({ number: trip.number, nextStep: 'ARRIVED_PICKUP', lrNumber });
    expect(detail.consignee.name).toBe('FreshMart Retail Pvt Ltd');
    expect(detail.pickup.city).toBe('Pune');
    expectNoConfidential(detail);

    // Acknowledge (optional) once.
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'ACKNOWLEDGE' })).status()).toBe(200);
    expect(await code(await app.post(`/driver/trips/${trip.id}/steps`, { step: 'ACKNOWLEDGE' }))).toBe('ALREADY_RECORDED');

    // Order is enforced.
    expect(await code(await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_STARTED' }))).toBe('OUT_OF_ORDER');
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'ARRIVED_PICKUP' })).status()).toBe(200);
    expect(await code(await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_COMPLETED' }))).toBe('OUT_OF_ORDER');
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_STARTED' })).status()).toBe(200);
    expect(await code(await app.post(`/driver/trips/${trip.id}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() }))).toBe('OUT_OF_ORDER');
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_COMPLETED' })).status()).toBe(200);
    const dep = await app.post(`/driver/trips/${trip.id}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() });
    expect(dep.status(), await dep.text()).toBe(200);
    expect((await dep.json()).trip.nextStep).toBe('ARRIVED_DROP');
    // Same status flow as the carrier desk: the shipper sees In transit.
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('IN_TRANSIT');

    // Location update and a traffic delay (a notice: the trip stays on the road).
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOCATION', location: 'Solapur bypass' })).status()).toBe(200);
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.lastLocation).toBe('Solapur bypass');
    const delay = await app.multipart(
      `/driver/trips/${trip.id}/issues`,
      { reason: 'TRAFFIC_DELAY', description: 'Jam at the toll plaza', location: 'Solapur', newEta: new Date(Date.now() + 2 * 86400_000).toISOString() },
      { field: 'photo' },
    );
    expect(delay.status(), await delay.text()).toBe(201);
    const after = (await delay.json()).trip;
    expect(after.status).toBe('IN_TRANSIT');
    expect(after.issues[0]).toMatchObject({ reason: 'TRAFFIC_DELAY', label: 'Traffic delay', location: 'Solapur' });
    expect(after.issues[0].photos).toHaveLength(1);
    // Internal users see it: the carrier's bell and the shipper's trip.
    const carrierBell = (await (await vijay.get('/notifications')).json()).notifications;
    expect(carrierBell.some((n: any) => n.kind === 'DRIVER_ISSUE' && n.tripId === trip.id)).toBe(true);
    const shipperTrip = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(shipperTrip.delays.some((d: any) => d.source === 'DRIVER')).toBe(true);

    // Delivery is the driver's step; it does not confirm receipt for the consignee.
    expect(await code(await app.post(`/driver/trips/${trip.id}/steps`, { step: 'DELIVERED', goodQty: 10 }))).toBe('OUT_OF_ORDER');
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'ARRIVED_DROP' })).status()).toBe(200);
    const del = await app.post(`/driver/trips/${trip.id}/steps`, { step: 'DELIVERED', goodQty: 10, damagedQty: 0 });
    expect(del.status(), await del.text()).toBe(200);
    expect((await del.json()).trip.nextStep).toBe('POD');
    const st = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(st.status).toBe('DELIVERED');
    expect(st.receipt).toBeNull();

    // POD: a page is required; an upload never approves itself, the shipper does.
    expect((await app.multipart(`/driver/trips/${trip.id}/pod`, {})).status()).toBe(400);
    const pod = await app.multipart(`/driver/trips/${trip.id}/pod`, {}, { field: 'photo' });
    expect(pod.status(), await pod.text()).toBe(200);
    expect((await pod.json()).trip.pod).toMatchObject({ uploaded: true, accepted: false });
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('DELIVERED');
    expect((await anita.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(200);
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('POD_RECEIVED');

    // Finished trips move to history.
    expect((await (await app.get('/driver/trips?tab=current')).json()).trips.map((t: any) => t.id)).not.toContain(trip.id);
    expect((await (await app.get('/driver/trips?tab=history')).json()).trips.map((t: any) => t.id)).toContain(trip.id);
  });

  test('a breakdown reported by the driver puts the trip on hold for the carrier, marked as from the driver', async ({ request }) => {
    const t2 = await portalTrip(request);
    for (const step of ['ARRIVED_PICKUP', 'LOADING_STARTED', 'LOADING_COMPLETED'])
      expect((await t2.driver.app.post(`/driver/trips/${t2.trip.id}/steps`, { step })).status()).toBe(200);
    expect((await t2.driver.app.post(`/driver/trips/${t2.trip.id}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() })).status()).toBe(200);
    const res = await t2.driver.app.post(`/driver/trips/${t2.trip.id}/issues`, { reason: 'VEHICLE_BREAKDOWN', description: 'Clutch failed near Indapur' });
    expect(res.status(), await res.text()).toBe(201);
    expect((await res.json()).trip.status).toBe('ON_HOLD');
    const load = (await (await t2.vijay.get(`/carrier/loads/${t2.trip.id}`)).json()).load;
    expect(load.execution.exception).toMatchObject({ kind: 'BREAKDOWN', source: 'DRIVER' });
  });

  test('a driver cannot see or change another driver\'s trip, nor reach the desk, rates or the shipper side', async ({ request }) => {
    const { trip } = await portalTrip(request);
    const ramesh = await portalClient(request, PORTAL.ramesh);
    expect((await ramesh.get(`/driver/trips/${trip.id}`)).status()).toBe(404);
    expect((await ramesh.post(`/driver/trips/${trip.id}/steps`, { step: 'ARRIVED_PICKUP' })).status()).toBe(404);
    expect((await ramesh.post(`/driver/trips/${trip.id}/issues`, { reason: 'OTHER', description: 'x' })).status()).toBe(404);
    expect((await (await ramesh.get('/driver/trips?tab=current')).json()).trips.map((t: any) => t.id)).not.toContain(trip.id);
    // Another carrier's driver too.
    const harish = await portalClient(request, PORTAL.harish);
    expect((await harish.get(`/driver/trips/${trip.id}`)).status()).toBe(404);
    // No internal APIs: loads, rates, contracts, drivers, users, shipper trips, consignees, the assistant.
    for (const path of ['/carrier/loads', `/carrier/loads/${trip.id}`, '/carrier/rate-cards', '/carrier/drivers', '/carrier/users', '/trips', `/trips/${trip.id}`, '/rate-cards', '/consignees', '/users', '/assistant/conversations'])
      expect((await ramesh.get(path)).status(), path).toBe(403);
    // Cannot change the shipment, carrier or assignment.
    expect((await ramesh.post(`/carrier/loads/${trip.id}/assign`, { truckId: 'x', driverId: 'x' })).status()).toBe(403);
    expect((await ramesh.patch(`/trips/${trip.id}`, { notes: 'x' })).status()).toBe(403);
  });

  test('extra fields in a step body are ignored: the driver cannot set freight, carrier or status', async ({ request }) => {
    const { trip, driver, anita } = await portalTrip(request);
    const before = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    const res = await driver.app.post(`/driver/trips/${trip.id}/steps`, {
      step: 'ARRIVED_PICKUP', awardedAmount: 1, carrierId: 'x', status: 'CLOSED', driverId: 'x', consigneeId: null,
    });
    expect(res.status()).toBe(200);
    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.status).toBe('READY_FOR_PICKUP');
    expect(t.carrier).toEqual(before.carrier);
    expect(t.consignee?.id).toBe(before.consignee?.id);
  });

  test('before the LR the driver may acknowledge but not start', async ({ request }) => {
    const { trip, driver } = await portalTrip(request, { lr: false });
    const d = (await (await driver.app.get(`/driver/trips/${trip.id}`)).json()).trip;
    expect(d.nextStep).toBe('ACKNOWLEDGE');
    expect((await driver.app.post(`/driver/trips/${trip.id}/steps`, { step: 'ACKNOWLEDGE' })).status()).toBe(200);
    expect(await code(await driver.app.post(`/driver/trips/${trip.id}/steps`, { step: 'ARRIVED_PICKUP' }))).toBe('NOT_DISPATCHED');
    // "Pickup not ready" before departure is a notice for the office, not a status change.
    const r = await driver.app.post(`/driver/trips/${trip.id}/issues`, { reason: 'PICKUP_DELAY', description: 'Dock closed till 2 pm' });
    expect(r.status(), await r.text()).toBe(201);
    expect((await r.json()).trip.status).toBe('TRUCK_CONFIRMED');
  });
});

test.describe('Driver assignment and access (internal users)', () => {
  test('reassignment keeps the history, the old driver loses the trip and is told; busy drivers are refused', async ({ request }) => {
    const { trip, driver, vijay, anita } = await portalTrip(request, { lr: false });
    const second = await driverWithApp(request);
    const re = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: driver.truck.id, driverId: second.record.id });
    expect(re.status(), await re.text()).toBe(200);
    const load = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(load.driverHistory).toHaveLength(2);
    expect(load.driverHistory[0]).toMatchObject({ driverName: second.record.name, current: true });
    expect(load.driverHistory[1]).toMatchObject({ driverName: driver.record.name, current: false, endReason: 'REASSIGNED' });
    // The shipper sees the same history.
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.driverHistory).toHaveLength(2);
    // Old driver: no access, notified; new driver: has it, notified.
    expect((await driver.app.get(`/driver/trips/${trip.id}`)).status()).toBe(404);
    const oldBell = (await (await driver.app.get('/notifications')).json()).notifications;
    expect(oldBell.some((n: any) => n.kind === 'TRIP_REASSIGNED' && n.tripId === trip.id)).toBe(true);
    expect((await second.app.get(`/driver/trips/${trip.id}`)).status()).toBe(200);
    const history = (await (await driver.app.get('/driver/trips?tab=history')).json()).trips;
    expect(history.find((t: any) => t.id === trip.id)).toMatchObject({ handedOver: true, canOpen: false });

    // The second driver is now busy: another load cannot take them.
    const other = await portalTrip(request, { lr: false });
    const busy = await vijay.post(`/carrier/loads/${other.trip.id}/assign`, { truckId: other.driver.truck.id, driverId: second.record.id });
    expect(busy.status()).toBe(409);
    expect(await code(busy)).toBe('DRIVER_BUSY');
  });

  test('driver app access: only owner or traffic manager grant it; revoking or deactivating ends the session at once', async ({ request }) => {
    const f = await freshFleet(request);
    const suresh = await asUser(request, USERS.carrierAccounts);
    expect((await suresh.post(`/carrier/drivers/${f.driver.id}/access`, { email: `x.${uniq()}@kaveri.test` })).status()).toBe(403);
    const other = await asUser(request, USERS.otherCarrier);
    expect((await other.post(`/carrier/drivers/${f.driver.id}/access`, { email: `y.${uniq()}@kaveri.test` })).status()).toBe(404);
    const vijay = await asUser(request, USERS.carrier);
    // Email in use is refused.
    expect((await vijay.post(`/carrier/drivers/${f.driver.id}/access`, { email: USERS.carrierTraffic.email })).status()).toBe(409);
    const g = await vijay.post(`/carrier/drivers/${f.driver.id}/access`, { email: `z.${uniq()}@kaveri.test` });
    const app = await acceptInvite(request, (await g.json()).access.invitePath);
    expect((await app.get('/driver/home')).status()).toBe(200);
    // The driver list shows the login, and internal user lists never include it.
    const row = (await (await vijay.get('/carrier/drivers')).json()).drivers.find((d: any) => d.id === f.driver.id);
    expect(row.access.status).toBe('ACTIVE');
    const users = (await (await vijay.get('/carrier/users')).json());
    expect(JSON.stringify(users)).not.toContain('DRIVER');

    expect((await vijay.delete(`/carrier/drivers/${f.driver.id}/access`)).status()).toBe(200);
    expect((await app.get('/driver/home')).status()).toBe(401);

    // Re-grant, sign in again, then deactivate the driver record: access ends.
    const g2 = await vijay.post(`/carrier/drivers/${f.driver.id}/access`, {});
    expect(g2.status(), await g2.text()).toBe(200);
    const app2 = await acceptInvite(request, (await g2.json()).access.invitePath, 'Welcome456');
    expect((await app2.get('/driver/home')).status()).toBe(200);
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.patch(`/carrier/drivers/${f.driver.id}`, { isActive: false })).status()).toBe(200);
    expect((await app2.get('/driver/home')).status()).toBe(401);
  });
});

test.describe('Consignee master and shipment assignment (internal users)', () => {
  test('create, search, duplicate detection by name, email and mobile; other shippers are separate', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const tag = uniq();
    const name = `Annapurna Stores ${tag}`;
    const phone = `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    const created = await anita.post('/consignees', { name, contactName: 'Latha', phone, city: 'Chennai', postalCode: '600058' });
    expect(created.status(), await created.text()).toBe(201);
    const c = (await created.json()).consignee;
    expect(c.number).toMatch(/^CN-\d+$/);
    expect(c.loginStatus).toBe('NONE');
    // Only a name is needed now; without one it is refused.
    const missing = await anita.post('/consignees', { phone: '9000000077' });
    expect(missing.status()).toBe(400);
    expect(Object.keys((await missing.json()).error.fields)).toContain('name');
    expect((await anita.post('/consignees', { name: `Name Only ${tag}` })).status()).toBe(201);

    for (const body of [
      { name: name.toUpperCase().replace(/ /g, '  '), phone: '9000000001' }, // same name, other spacing and case
      { name: `Other ${tag}`, phone }, // same mobile
    ]) {
      const dup = await anita.post('/consignees', body);
      expect(dup.status()).toBe(409);
      const err = (await dup.json()).error;
      expect(err.code).toBe('DUPLICATE_CONSIGNEE');
      expect(err.duplicateOf).toMatchObject({ id: c.id, number: c.number });
    }
    expect((await (await anita.get(`/consignees?q=${encodeURIComponent('annapurna stores ' + tag)}`)).json()).consignees.map((x: any) => x.id)).toEqual([c.id]);
    expect((await (await anita.get(`/consignees?q=${phone.slice(-6)}`)).json()).consignees.map((x: any) => x.id)).toContain(c.id);

    // A booking executive may add; another shipper cannot see it and may keep its own record of the same name.
    const karthik = await asUser(request, USERS.shipperExec);
    expect((await karthik.post('/consignees', { name: `Exec Added ${tag}`, email: `exec.${tag}@stores.test` })).status()).toBe(201);
    const meera = await asUser(request, USERS.otherShipper);
    expect((await meera.get(`/consignees/${c.id}`)).status()).toBe(404);
    expect((await meera.patch(`/consignees/${c.id}`, { name: 'Hijack' })).status()).toBe(404);
    expect((await meera.post('/consignees', { name, phone: '9000000002' })).status()).toBe(201);
    // Carriers and portals cannot use the consignee master.
    expect((await (await asUser(request, USERS.carrier)).get('/consignees')).status()).toBe(403);
    expect((await (await portalClient(request, PORTAL.freshmart)).get('/consignees')).status()).toBe(403);
  });

  test('assign at booking, change with a reason, history kept; another shipper\'s consignee is refused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const fresh = await consigneeId(anita, 'FreshMart Retail Pvt Ltd');
    const metro = await consigneeId(anita, 'Metro Wholesale Stores');
    const trip = await book(anita, r, { consigneeId: fresh });
    let t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.consignee).toMatchObject({ id: fresh, name: 'FreshMart Retail Pvt Ltd' });

    const noReason = await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: metro });
    expect(noReason.status()).toBe(400);
    const ok = await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: metro, reason: 'Order moved to Metro' });
    expect(ok.status(), await ok.text()).toBe(200);
    t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.consignee.id).toBe(metro);
    expect(t.consigneeHistory.map((h: any) => h.action)).toEqual(['CONSIGNEE_ASSIGNED', 'CONSIGNEE_CHANGED']);
    expect(t.consigneeHistory[1]).toMatchObject({ from: 'FreshMart Retail Pvt Ltd', to: 'Metro Wholesale Stores', reason: 'Order moved to Metro' });
    // The new consignee sees it, the old one no longer does.
    expect((await (await portalClient(request, PORTAL.metro)).get(`/consignee/shipments/${trip.id}`)).status()).toBe(200);
    expect((await (await portalClient(request, PORTAL.freshmart)).get(`/consignee/shipments/${trip.id}`)).status()).toBe(404);

    // Coastal's consignee id cannot be used by Sunrise, at booking or later.
    const meera = await asUser(request, USERS.otherShipper);
    const cbe = (await (await meera.get('/consignees?q=Coimbatore')).json()).consignees[0].id;
    expect((await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: cbe, reason: 'x' })).status()).toBe(400);
    const res = await anita.post('/bookings', {
      pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: new Date(Date.now() + 5.5 * 3600_000 + 86400_000).toISOString().slice(0, 10),
      reportingAt: `${new Date(Date.now() + 5.5 * 3600_000 + 86400_000).toISOString().slice(0, 10)}T09:00`, truckType: '32ft MXL',
      materials: [{ name: 'Biscuits', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 14, consigneeId: cbe,
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).error.fields.consigneeId).toBeTruthy();
    // Another shipper cannot change this shipment's consignee.
    expect((await meera.put(`/trips/${trip.id}/consignee`, { consigneeId: cbe })).status()).toBe(404);
  });

  test('portal logins for a consignee: only admins grant them; deactivating the consignee ends access', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const tag = uniq();
    const c = (await (await anita.post('/consignees', { name: `Login Test ${tag}`, email: `rcv.${tag}@login.test` })).json()).consignee;
    const karthik = await asUser(request, USERS.shipperExec);
    expect((await karthik.post(`/consignees/${c.id}/access`, { email: `a.${tag}@login.test`, name: 'A' })).status()).toBe(403);
    const g = await anita.post(`/consignees/${c.id}/access`, { name: 'Receiving desk' });
    expect(g.status(), await g.text()).toBe(200);
    const access = (await g.json()).access;
    expect(access).toMatchObject({ status: 'INVITED', email: `rcv.${tag}@login.test` });
    const portal = await acceptInvite(request, access.invitePath);
    expect((await portal.get('/consignee/home')).status()).toBe(200);
    // Internal user list and bell fan-out never include it.
    expect(JSON.stringify(await (await anita.get('/users')).json())).not.toContain(`rcv.${tag}`);
    expect((await anita.patch(`/consignees/${c.id}`, { isActive: false })).status()).toBe(200);
    expect((await portal.get('/consignee/home')).status()).toBe(401);
    expect((await request.post(`${API_URL}/auth/login`, { data: { email: `rcv.${tag}@login.test`, password: 'Welcome123' } })).status()).toBe(401);
  });
});

test.describe('Consignee portal API', () => {
  test('sees only own shipments, confirms receipt with shortage and photos, separate from the driver\'s delivery', async ({ request }) => {
    const { trip, driver, anita, vijay } = await portalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);

    const incoming = (await (await fresh.get('/consignee/shipments?tab=incoming')).json()).shipments;
    expect(incoming.map((s: any) => s.id)).toContain(trip.id);
    let s = (await (await fresh.get(`/consignee/shipments/${trip.id}`)).json()).shipment;
    expect(s).toMatchObject({ number: trip.number, receipt: 'NOT_YET', canConfirmReceipt: false });
    expect(s.driver).toMatchObject({ name: driver.record.name }); // dispatched: driver shown
    expectNoConfidential(s);

    // Ready to receive is a note for the carrier.
    expect((await fresh.post(`/consignee/shipments/${trip.id}/ready`, { note: 'Dock 3 free after 10' })).status()).toBe(200);
    expect((await (await vijay.get('/notifications')).json()).notifications.some((n: any) => n.kind === 'CONSIGNEE_READY' && n.tripId === trip.id)).toBe(true);

    // Not before the truck arrives.
    expect(await code(await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED' }))).toBe('WRONG_STATE');
    await driveToDrop(driver.app, trip.id);
    s = (await (await fresh.get(`/consignee/shipments/${trip.id}`)).json()).shipment;
    expect(s).toMatchObject({ receipt: 'PENDING', canConfirmReceipt: true });
    expect((await (await fresh.get('/notifications')).json()).notifications.some((n: any) => n.kind === 'SHIPMENT_ARRIVING' && n.tripId === trip.id)).toBe(true);

    // The driver delivers: the consignee still has to confirm.
    expect((await driver.app.post(`/driver/trips/${trip.id}/steps`, { step: 'DELIVERED', goodQty: 10 })).status()).toBe(200);
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.receipt).toBeNull();
    const home = await (await fresh.get('/consignee/home')).json();
    expect(home.pendingConfirmation.map((x: any) => x.id)).toContain(trip.id);

    // Validation: a discrepancy needs counts and remarks; a rejection a reason.
    const bad = await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED_WITH_DISCREPANCY' });
    expect(bad.status()).toBe(400);
    expect(Object.keys((await bad.json()).error.fields)).toEqual(['remarks']); // counts are optional; the damage must be described
    expect((await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'REJECTED' })).status()).toBe(400);

    const photo = await fresh.multipart(`/consignee/shipments/${trip.id}/files`, {}, { field: 'file', name: 'damage.png' });
    expect(photo.status(), await photo.text()).toBe(201);
    const ok = await fresh.post(`/consignee/shipments/${trip.id}/receipt`, {
      outcome: 'ACCEPTED_WITH_DISCREPANCY', receivedQty: 9, shortQty: 1, damagedQty: 1, remarks: 'One carton short, one crushed',
    });
    expect(ok.status(), await ok.text()).toBe(200);
    s = (await ok.json()).shipment;
    expect(s.receiptDetail).toMatchObject({ outcome: 'ACCEPTED_WITH_DISCREPANCY', shortQty: 1, damagedQty: 1 });
    expect(s.documents.files).toHaveLength(1);
    expect(await code(await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED' }))).toBe('ALREADY_RECORDED');

    // The shipper sees the receipt separately from the driver's delivery, is notified, and can open the photo.
    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.status).toBe('DELIVERED');
    expect(t.receipt).toMatchObject({ outcome: 'ACCEPTED_WITH_DISCREPANCY', remarks: 'One carton short, one crushed' });
    expect((await (await anita.get('/notifications')).json()).notifications.some((n: any) => n.kind === 'RECEIPT_DISCREPANCY' && n.tripId === trip.id)).toBe(true);
    expect((await anita.get(`/trips/${trip.id}/files/${s.documents.files[0].id}`)).status()).toBe(200);
    // The carrier cannot open receipt photos (shipper's evidence).
    expect((await vijay.get(`/carrier/loads/${trip.id}/files/${s.documents.files[0].id}`)).status()).toBe(404);
  });

  test('cannot see unrelated shipments, other shippers\' data, internal APIs or confidential fields', async ({ request }) => {
    const { trip, anita } = await portalTrip(request);
    const metro = await portalClient(request, PORTAL.metro);
    const cbe = await portalClient(request, PORTAL.cbe);
    for (const c of [metro, cbe]) {
      expect((await c.get(`/consignee/shipments/${trip.id}`)).status()).toBe(404);
      expect((await c.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED' })).status()).toBe(404);
      expect((await c.post(`/consignee/shipments/${trip.id}/ready`, {})).status()).toBe(404);
      const all = [...(await (await c.get('/consignee/shipments?tab=incoming')).json()).shipments, ...(await (await c.get('/consignee/shipments?tab=history')).json()).shipments];
      expect(all.map((s: any) => s.id)).not.toContain(trip.id);
    }
    // A shipment of the same shipper with no consignee is not visible either.
    const r = await refs(anita);
    const plain = await book(anita, r);
    const fresh = await portalClient(request, PORTAL.freshmart);
    expect((await fresh.get(`/consignee/shipments/${plain.id}`)).status()).toBe(404);
    for (const path of ['/trips', `/trips/${trip.id}`, '/consignees', '/users', '/rate-cards', '/carriers', '/carrier/loads', '/driver/home', '/approvals', '/assistant/conversations'])
      expect((await fresh.get(path)).status(), path).toBe(403);
    expect((await fresh.put(`/trips/${trip.id}/consignee`, { consigneeId: null })).status()).toBe(403);
    expect((await fresh.patch(`/trips/${trip.id}`, { notes: 'x' })).status()).toBe(403);
    expectNoConfidential(await (await fresh.get('/consignee/home')).json());
    expectNoConfidential(await (await fresh.get(`/consignee/shipments/${trip.id}`)).json());
  });

  test('a driver token is not a consignee token and the reverse; unauthenticated calls are refused', async ({ request }) => {
    const ramesh = await portalClient(request, PORTAL.ramesh);
    const fresh = await portalClient(request, PORTAL.freshmart);
    expect((await ramesh.get('/consignee/home')).status()).toBe(403);
    expect((await fresh.get('/driver/home')).status()).toBe(403);
    expect((await request.get(`${API_URL}/driver/home`)).status()).toBe(401);
    expect((await request.get(`${API_URL}/consignee/home`)).status()).toBe(401);
    // The session tells the app which portal and permissions to show; it cannot be changed from the client.
    const me = (await (await fresh.get('/auth/me')).json()).user;
    expect(me).toMatchObject({ portal: 'CONSIGNEE', role: 'CONSIGNEE' });
    expect(me.permissions).toEqual(expect.arrayContaining(['consignee.confirm_delivery']));
    expect(me.permissions).not.toContain('shipment.create');
    const anita = await asUser(request, USERS.shipperHead);
    const anitaMe = (await (await anita.get('/auth/me')).json()).user;
    expect(anitaMe).toMatchObject({ portal: 'SHIPPER' });
    expect(anitaMe.permissions).toEqual(expect.arrayContaining(['consignee.create', 'user.manage']));
  });
});
