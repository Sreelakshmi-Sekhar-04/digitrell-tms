import { expect, test } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { PORTAL, driveToDrop, expectNoConfidential, portalClient, portalTrip } from './portals.helpers';
import { errOf } from './lr-pod.helpers';
import { awardedTrip, refs } from './trips.helpers';
import { freshFleet } from './lr.helpers';

const today = () => new Date().toISOString().slice(0, 10);
type Form = { form(p: string, f?: Record<string, string>, files?: { field: string; name?: string; mimeType?: string; buffer?: Buffer }[]): Promise<any> };
const submit = (app: Form, tripId: string, over: Record<string, string> = {}, receipt = false) =>
  app.form(`/driver/trips/${tripId}/expenses`, { type: 'DIESEL', amount: '1500', expenseDate: today(), remarks: 'Diesel at Solapur', ...over }, receipt ? [{ field: 'receipt', name: 'bill.png' }] : []);
type Expense = { id: string; status: string; amount: number; source: string; rejectReason: string | null; remarks: string | null; hasReceipt: boolean };
const expensesOf = async (c: { get(p: string): Promise<any> }, path: string) => (await (await c.get(path)).json()) as { expenses: Expense[]; approvedTotal: number; submittedTotal: number };

test.describe('Driver expenses', () => {
  test('the driver submits an expense: it is SUBMITTED, with a receipt, and counts for nothing until the carrier approves', async ({ request }) => {
    const { trip, driver, vijay } = await portalTrip(request);
    const app = driver.app;
    const res = await submit(app, trip.id, {}, true);
    expect(res.status(), await res.text()).toBe(201);
    const list = await res.json();
    expect(list.expenses).toHaveLength(1);
    expect(list.expenses[0]).toMatchObject({ type: 'DIESEL', amount: 1500, currency: 'INR', status: 'SUBMITTED', source: 'DRIVER', hasReceipt: true, remarks: 'Diesel at Solapur' });
    expect(list.approvedTotal).toBe(0);
    expect(list.submittedTotal).toBe(1500);
    // the driver can open the receipt, and sees only own expenses
    expect((await app.get(`/driver/trips/${trip.id}/expenses/${list.expenses[0].id}/receipt`)).status()).toBe(200);
    expect((await expensesOf(app, `/driver/trips/${trip.id}/expenses`)).expenses).toHaveLength(1);
    // the carrier sees it waiting; the settlement does not count it
    const mine = await expensesOf(vijay, `/carrier/loads/${trip.id}/expenses`);
    expect(mine.expenses[0]).toMatchObject({ status: 'SUBMITTED', createdBy: expect.any(String) });
    const money = await (await vijay.get(`/carrier/loads/${trip.id}/money`)).json();
    expect(money.expenses).toBe(0);
  });

  test('validation: category, amount, date, currency and receipt type', async ({ request }) => {
    const { trip, driver } = await portalTrip(request);
    const bad = async (over: Record<string, string>, field: string, receipt?: { name: string; mimeType: string }) => {
      const res = receipt
        ? await driver.app.form(`/driver/trips/${trip.id}/expenses`, { type: 'TOLL', amount: '100', expenseDate: today(), ...over }, [{ field: 'receipt', name: receipt.name, mimeType: receipt.mimeType, buffer: Buffer.from('not an image') }])
        : await submit(driver.app, trip.id, over);
      expect(res.status(), JSON.stringify(over)).toBe(400);
      if (field) expect(Object.keys((await errOf(res)).fields ?? {}), JSON.stringify(over)).toContain(field);
    };
    await bad({ type: 'LUNCH' }, 'type');
    await bad({ amount: '0' }, 'amount');
    await bad({ amount: '-50' }, 'amount');
    await bad({ amount: 'abc' }, 'amount');
    await bad({ amount: '' }, 'amount');
    await bad({ expenseDate: '' }, 'expenseDate');
    await bad({ expenseDate: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10) }, 'expenseDate');
    await bad({ currency: 'USD' }, 'currency');
    await bad({ remarks: 'x'.repeat(201) }, 'remarks');
    await bad({}, '', { name: 'bill.txt', mimeType: 'text/plain' });
    // boundary: the smallest amount and every category are accepted
    expect((await submit(driver.app, trip.id, { amount: '1', type: 'TOLL' })).status()).toBe(201);
    for (const type of ['LOADING', 'UNLOADING', 'PARKING', 'FOOD', 'REPAIR', 'OTHER']) expect((await submit(driver.app, trip.id, { type, amount: '10.50' })).status(), type).toBe(201);
  });

  test('the owner approves, accounts rejects with a reason; reviewed expenses are final; the driver sees the outcome', async ({ request }) => {
    const { trip, driver, vijay } = await portalTrip(request);
    const suresh = await asUser(request, USERS.carrierAccounts);
    const a = (await (await submit(driver.app, trip.id, { amount: '2000', remarks: 'Toll plaza' })).json()).expenses[0] as Expense;
    const b = (await (await submit(driver.app, trip.id, { type: 'FOOD', amount: '400', remarks: 'Meals' })).json()).expenses.find((e: Expense) => e.remarks === 'Meals') as Expense;
    const base = `/carrier/loads/${trip.id}/expenses`;
    // reject needs a reason
    const noReason = await suresh.post(`${base}/${b.id}/reject`, {});
    expect(noReason.status()).toBe(400);
    expect((await errOf(noReason)).fields!.reason).toBeTruthy();
    expect((await suresh.post(`${base}/${b.id}/reject`, { reason: 'Meals are not reimbursed' })).status()).toBe(200);
    const ok = await vijay.post(`${base}/${a.id}/approve`, {});
    expect(ok.status(), await ok.text()).toBe(200);
    // settlement counts approved only
    const list = await expensesOf(vijay, base);
    expect(list.expenses.find((e) => e.id === a.id)).toMatchObject({ status: 'APPROVED' });
    expect(list.expenses.find((e) => e.id === b.id)).toMatchObject({ status: 'REJECTED', rejectReason: 'Meals are not reimbursed' });
    expect(list).toMatchObject({ approvedTotal: 2000, submittedTotal: 0 });
    const money = await (await vijay.get(`/carrier/loads/${trip.id}/money`)).json();
    expect(money.expenses).toBe(2000);
    // final
    expect((await vijay.post(`${base}/${a.id}/reject`, { reason: 'changed my mind' })).status()).toBe(409);
    expect((await vijay.post(`${base}/${b.id}/approve`, {})).status()).toBe(409);
    expect((await vijay.delete(`${base}/${a.id}`)).status()).toBe(409); // an approved driver expense is not removable
    // the driver sees the outcome and the reason
    const mine = await expensesOf(driver.app, `/driver/trips/${trip.id}/expenses`);
    expect(mine.expenses.find((e) => e.id === b.id)).toMatchObject({ status: 'REJECTED', rejectReason: 'Meals are not reimbursed' });
    expect(mine.approvedTotal).toBe(2000);
  });

  test('the carrier desk adds an expense: approved at once only for owner or accounts, else it waits (maker-checker)', async ({ request }) => {
    const { trip, driver, vijay } = await portalTrip(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const suresh = await asUser(request, USERS.carrierAccounts);
    const base = `/carrier/loads/${trip.id}/expenses`;
    const add = await divya.multipart(base, { type: 'PARKING', amount: '250', expenseDate: today(), remarks: 'Yard fee' });
    expect(add.status(), await add.text()).toBe(201);
    const desk = (await add.json()).expenses[0] as Expense;
    expect(desk).toMatchObject({ status: 'SUBMITTED', source: 'CARRIER', amount: 250 }); // traffic manager cannot also approve
    expect((await divya.delete(`${base}/${desk.id}`)).status()).toBe(200); // a waiting entry can be removed
    const byOwner = await vijay.multipart(base, { type: 'PARKING', amount: '250', expenseDate: today(), remarks: 'Yard fee' });
    const approved = (await byOwner.json()).expenses[0] as Expense;
    expect(approved).toMatchObject({ status: 'APPROVED', source: 'CARRIER', amount: 250 });
    expect((await divya.delete(`${base}/${approved.id}`)).status()).toBe(403); // only a reviewer removes an approved one
    // the driver sees the entries on their own name, including the ones the desk made for them
    expect((await expensesOf(driver.app, `/driver/trips/${trip.id}/expenses`)).approvedTotal).toBe(250);
    expect((await suresh.multipart(base, { type: 'PARKING', amount: '250', expenseDate: today() })).status()).toBe(403); // accounts reviews, does not enter
    const waiting = (await (await submit(driver.app, trip.id, { amount: '99' })).json()).expenses[0] as Expense;
    expect((await vijay.delete(`${base}/${waiting.id}`)).status()).toBe(200);
    expect((await expensesOf(vijay, base)).expenses.map((e) => e.id)).not.toContain(waiting.id);
  });

  test('roles: traffic manager cannot review; accounts and owner can; drivers cannot reach the carrier routes', async ({ request }) => {
    const { trip, driver, vijay } = await portalTrip(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const suresh = await asUser(request, USERS.carrierAccounts);
    const e = (await (await submit(driver.app, trip.id)).json()).expenses[0] as Expense;
    const base = `/carrier/loads/${trip.id}/expenses/${e.id}`;
    const approve = await divya.post(`${base}/approve`, {});
    expect(approve.status()).toBe(403);
    expect((await errOf(approve)).message).toMatch(/owner or accounts/);
    expect((await divya.post(`${base}/reject`, { reason: 'x' })).status()).toBe(403);
    expect((await expensesOf(vijay, `/carrier/loads/${trip.id}/expenses`)).expenses[0].status).toBe('SUBMITTED');
    expect((await suresh.get(`/carrier/loads/${trip.id}/expenses`)).status()).toBe(200);
    expect((await suresh.post(`${base}/approve`, {})).status()).toBe(200);
    expect([401, 403]).toContain((await driver.app.post(`${base}/approve`, {})).status());
    expect([401, 403]).toContain((await driver.app.get(`/carrier/loads/${trip.id}/expenses`)).status());
  });

  test('isolation: another carrier, another driver and a shipper cannot see, review or submit expenses on this trip', async ({ request }) => {
    const { trip, driver, anita } = await portalTrip(request);
    const e = (await (await submit(driver.app, trip.id, { remarks: 'Private note' })).json()).expenses[0] as Expense;
    const arjun = await asUser(request, USERS.otherCarrier);
    const base = `/carrier/loads/${trip.id}/expenses`;
    expect((await arjun.get(base)).status()).toBe(404);
    expect((await arjun.post(`${base}/${e.id}/approve`, {})).status()).toBe(404);
    expect((await arjun.post(`${base}/${e.id}/reject`, { reason: 'x' })).status()).toBe(404);
    expect((await arjun.delete(`${base}/${e.id}`)).status()).toBe(404);
    expect((await arjun.get(`${base}/${e.id}/receipt`)).status()).toBe(404);
    expect((await arjun.multipart(base, { type: 'TOLL', amount: '1', expenseDate: today() })).status()).toBe(404);
    // a driver of another carrier, and another Kaveri driver who is not on this trip
    const harish = await portalClient(request, PORTAL.harish);
    expect((await harish.get(`/driver/trips/${trip.id}/expenses`)).status()).toBe(404);
    expect((await submit(harish, trip.id)).status()).toBe(404);
    const other = await portalClient(request, PORTAL.ramesh);
    expect((await other.get(`/driver/trips/${trip.id}/expenses`)).status()).toBe(404);
    expect((await submit(other, trip.id)).status()).toBe(404);
    expect((await other.get(`/driver/trips/${trip.id}/expenses/${e.id}/receipt`)).status()).toBe(404);
    // the shipper and the consignee have no expense routes
    expect([403, 404]).toContain((await anita.get(base)).status());
    const fresh = await portalClient(request, PORTAL.freshmart);
    expect([401, 403, 404]).toContain((await fresh.get(`/driver/trips/${trip.id}/expenses`)).status());
  });

  test('expenses never appear in anything the shipper or the consignee sees; the driver sees no money besides expenses', async ({ request }) => {
    const { trip, driver, anita, vijay } = await portalTrip(request);
    const marker = `Marker${uniq()}`;
    const e = (await (await submit(driver.app, trip.id, { amount: '7777', remarks: marker })).json()).expenses[0] as Expense;
    expect((await vijay.post(`/carrier/loads/${trip.id}/expenses/${e.id}/approve`, {})).status()).toBe(200);
    await driveToDrop(driver.app, trip.id);
    const fresh = await portalClient(request, PORTAL.freshmart);
    const shipperSide = [
      await (await anita.get(`/trips/${trip.id}`)).text(),
      await (await anita.get('/trips?days=all')).text(),
      await (await anita.get('/approvals')).text(),
      await (await anita.get('/notifications')).text(),
      await (await anita.get(`/trips/${trip.id}/pods`)).text(),
      await (await anita.get(`/trips/${trip.id}/lr`)).text(),
      await (await anita.get('/insights/dashboard')).text(),
      await (await anita.get('/activity?days=90')).text(),
      await (await anita.get('/activity/export.csv')).text(),
    ].join('\n');
    expect(shipperSide).not.toContain('DRIVER_EXPENSE');
    expect(shipperSide).not.toContain(marker);
    expect(shipperSide).not.toContain('7777');
    expect(shipperSide.toLowerCase()).not.toContain('driverexpense');
    expect(shipperSide).not.toMatch(/"expenses?"/);
    const consigneeSide = (await (await fresh.get(`/consignee/shipments/${trip.id}`)).text()) + (await (await fresh.get('/consignee/home')).text());
    expect(consigneeSide).not.toContain(marker);
    expect(consigneeSide).not.toMatch(/"expenses?"/);
    // the driver's own trip detail has no freight, budget or rates; the only "amount" in it is the driver's own expense list
    const { expenses, ...rest } = (await (await driver.app.get(`/driver/trips/${trip.id}`)).json()).trip;
    expectNoConfidential(rest);
    expect(expenses.map((x: { amount: number }) => x.amount)).toEqual([7777]);
    expect(JSON.stringify(expenses)).not.toMatch(/freight|budget|rate|invoice/i);
    expectNoConfidential(await (await driver.app.get('/driver/home')).json());
  });

  test('a trip with no driver assigned has no expenses to add', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const vijay = await asUser(request, USERS.carrier);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const res = await vijay.multipart(`/carrier/loads/${trip.id}/expenses`, { type: 'TOLL', amount: '50', expenseDate: today() });
    expect(res.status()).toBe(409);
    expect((await errOf(res)).message).toMatch(/Assign a truck and driver/);
  });
});

test.describe('Driver and truck assignment', () => {
  test('an inactive driver or an inactive truck is refused with a clear message; reactivating allows it', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const vijay = await asUser(request, USERS.carrier);
    const r = await refs(anita);
    const trip = await awardedTrip(request, anita, r, { pune: true });
    const f = await freshFleet(request);
    expect((await vijay.patch(`/carrier/drivers/${f.driver.id}`, { isActive: false })).status()).toBe(200);
    const noDriver = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id });
    expect(noDriver.status()).toBe(409);
    expect(await errOf(noDriver)).toMatchObject({ code: 'DRIVER_INACTIVE', fields: { driverId: 'That driver is inactive.' } });
    expect((await vijay.patch(`/carrier/drivers/${f.driver.id}`, { isActive: true })).status()).toBe(200);
    expect((await vijay.patch(`/carrier/trucks/${f.truck.id}`, { isActive: false })).status()).toBe(200);
    const noTruck = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id });
    expect(noTruck.status()).toBe(409);
    expect(await errOf(noTruck)).toMatchObject({ code: 'TRUCK_INACTIVE', fields: { truckId: 'That truck is inactive.' } });
    expect((await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.execution.truck).toBeFalsy();
    expect((await vijay.patch(`/carrier/trucks/${f.truck.id}`, { isActive: true })).status()).toBe(200);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id })).status()).toBe(200);
  });

  test('a truck or a driver already on another shipment is refused (overlap), also when only one of them clashes', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const vijay = await asUser(request, USERS.carrier);
    const r = await refs(anita);
    const a = await awardedTrip(request, anita, r, { pune: true });
    const b = await awardedTrip(request, anita, r, { pune: true });
    const f1 = await freshFleet(request);
    const f2 = await freshFleet(request);
    expect((await vijay.post(`/carrier/loads/${a.id}/assign`, { truckId: f1.truck.id, driverId: f1.driver.id })).status()).toBe(200);
    const sameTruck = await vijay.post(`/carrier/loads/${b.id}/assign`, { truckId: f1.truck.id, driverId: f2.driver.id });
    expect(sameTruck.status()).toBe(409);
    expect((await errOf(sameTruck)).code).toBe('TRUCK_BUSY');
    expect((await errOf(sameTruck)).message).toContain(a.number);
    const sameDriver = await vijay.post(`/carrier/loads/${b.id}/assign`, { truckId: f2.truck.id, driverId: f1.driver.id });
    expect(sameDriver.status()).toBe(409);
    expect((await errOf(sameDriver)).code).toBe('DRIVER_BUSY');
    expect((await vijay.post(`/carrier/loads/${b.id}/assign`, { truckId: f2.truck.id, driverId: f2.driver.id })).status()).toBe(200);
    // not one of this carrier's own trucks or drivers
    const c = await awardedTrip(request, anita, r, { pune: true });
    expect((await vijay.post(`/carrier/loads/${c.id}/assign`, { truckId: 'nope', driverId: f2.driver.id })).status()).toBe(400);
  });

  test('who may change the assignment: owner and traffic manager; accounts, drivers, shippers and other carriers are refused', async ({ request }) => {
    const { trip, driver, anita } = await portalTrip(request, { lr: false });
    const f = await freshFleet(request);
    const body = { truckId: f.truck.id, driverId: f.driver.id };
    expect((await (await asUser(request, USERS.carrierAccounts)).post(`/carrier/loads/${trip.id}/assign`, body)).status()).toBe(403);
    expect((await (await asUser(request, USERS.otherCarrier)).post(`/carrier/loads/${trip.id}/assign`, body)).status()).toBe(404);
    expect([401, 403]).toContain((await driver.app.post(`/carrier/loads/${trip.id}/assign`, body)).status());
    expect([401, 403, 404]).toContain((await anita.post(`/carrier/loads/${trip.id}/assign`, body)).status());
    const divya = await asUser(request, USERS.carrierTraffic);
    const ok = await divya.post(`/carrier/loads/${trip.id}/assign`, body);
    expect(ok.status(), await ok.text()).toBe(200);
  });
});

test.describe('Milestones with remarks and problems with the new categories', () => {
  test('driver steps and carrier events keep optional remarks, place and photo, shown on the timelines', async ({ request }) => {
    const { trip, driver, vijay } = await portalTrip(request);
    const app = driver.app;
    const arrived = await app.form(`/driver/trips/${trip.id}/steps`, { step: 'ARRIVED_PICKUP', remarks: 'Dock 2, queue of 3 trucks' }, [{ field: 'photo', name: 'dock.png' }]);
    expect(arrived.status(), await arrived.text()).toBe(200);
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_STARTED' })).status()).toBe(200);
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOADING_COMPLETED', remarks: 'Sealed, seal 40211' })).status()).toBe(200);
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() })).status()).toBe(200);
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOCATION', location: 'Solapur bypass', remarks: 'Tea stop' })).status()).toBe(200);
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'LOCATION', remarks: 'no place' })).status()).toBe(400); // a location update needs a place
    expect((await app.post(`/driver/trips/${trip.id}/steps`, { step: 'ARRIVED_DROP', remarks: 'x'.repeat(201) })).status()).toBe(400);
    const timeline = (await (await app.get(`/driver/trips/${trip.id}`)).json()).trip.timeline as { action: string; remarks: string | null; photo: unknown; location: string | null }[];
    expect(timeline.find((t) => t.action === 'TRACK_REACHED_PICKUP')).toMatchObject({ remarks: 'Dock 2, queue of 3 trucks', photo: { id: expect.any(String) } });
    expect(timeline.find((t) => t.action === 'DRIVER_LOADING_COMPLETED')).toMatchObject({ remarks: 'Sealed, seal 40211', photo: null });
    expect(timeline.find((t) => t.action === 'DRIVER_LOADING_STARTED')).toMatchObject({ remarks: null });
    expect(timeline.find((t) => t.action === 'TRACK_LOCATION')).toMatchObject({ location: 'Solapur bypass', remarks: 'Tea stop' });
    // the carrier sees the same remarks
    const events = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.execution.tracking.events as { remarks?: string | null; photo?: unknown }[];
    expect(events.map((e) => e.remarks)).toEqual(expect.arrayContaining(['Dock 2, queue of 3 trucks', 'Tea stop']));
    expect(events.find((e) => e.remarks === 'Dock 2, queue of 3 trucks')?.photo).toMatchObject({ id: expect.any(String) });
  });

  test('the carrier desk records milestones with remarks too', async ({ request }) => {
    const { trip, vijay } = await portalTrip(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP', location: 'Chakan', remarks: 'Gate pass taken' })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'LOADED', eta: new Date(Date.now() + 86400_000).toISOString(), remarks: 'Loaded 220 cartons' })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'LOCATION', remarks: 'x' })).status()).toBe(400);
    const events = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.execution.tracking.events as { remarks?: string | null }[];
    expect(events.map((e) => e.remarks)).toEqual(expect.arrayContaining(['Gate pass taken', 'Loaded 220 cartons']));
  });

  test('the 9 problem categories: delays are notices, the rest hold the trip; old and unknown codes are refused', async ({ request }) => {
    const { trip, driver, vijay, anita } = await portalTrip(request);
    for (const step of ['ARRIVED_PICKUP', 'LOADING_STARTED', 'LOADING_COMPLETED'])
      expect((await driver.app.post(`/driver/trips/${trip.id}/steps`, { step })).status()).toBe(200);
    expect((await driver.app.post(`/driver/trips/${trip.id}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() })).status()).toBe(200);
    for (const reason of ['PICKUP_NOT_READY', 'DELIVERY_LOCATION_UNAVAILABLE', 'VEHICLE_OR_CARGO_ISSUE', 'WHATEVER']) {
      const res = await driver.app.post(`/driver/trips/${trip.id}/issues`, { reason, description: 'old code' });
      expect(res.status(), reason).toBe(400);
      expect(Object.keys((await errOf(res)).fields!)).toContain('reason');
    }
    expect((await driver.app.post(`/driver/trips/${trip.id}/issues`, { reason: 'TRAFFIC_DELAY' })).status()).toBe(400); // a few words are needed
    for (const reason of ['TRAFFIC_DELAY', 'ROAD_BLOCKAGE', 'PICKUP_DELAY', 'DELIVERY_DELAY']) {
      const res = await driver.app.post(`/driver/trips/${trip.id}/issues`, { reason, description: `${reason} note` });
      expect(res.status(), `${reason}: ${await res.text()}`).toBe(201);
      expect((await res.json()).trip.status, reason).toBe('IN_TRANSIT');
    }
    const issues = (await (await driver.app.get(`/driver/trips/${trip.id}`)).json()).trip.issues as { reason: string; label: string }[];
    expect(issues.map((i) => i.label)).toEqual(expect.arrayContaining(['Traffic delay', 'Road blockage', 'Pickup delay', 'Delivery delay']));
    // Cargo issue holds the trip; the carrier and the shipper see it
    const hold = await driver.app.post(`/driver/trips/${trip.id}/issues`, { reason: 'CARGO_ISSUE', description: 'Load shifted', location: 'Latur' });
    expect(hold.status(), await hold.text()).toBe(201);
    expect((await hold.json()).trip.status).toBe('ON_HOLD');
    expect((await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.execution.exception).toMatchObject({ kind: 'OTHER', source: 'DRIVER' });
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('ON_HOLD');
  });

  test('every holding category puts a fresh trip on hold; the carrier desk can report the same categories', async ({ request }) => {
    for (const reason of ['VEHICLE_BREAKDOWN', 'ACCIDENT', 'VEHICLE_ISSUE', 'OTHER']) {
      const { trip, driver, anita } = await portalTrip(request);
      for (const step of ['ARRIVED_PICKUP', 'LOADING_STARTED', 'LOADING_COMPLETED']) await driver.app.post(`/driver/trips/${trip.id}/steps`, { step });
      await driver.app.post(`/driver/trips/${trip.id}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() });
      const res = await driver.app.post(`/driver/trips/${trip.id}/issues`, { reason, description: `${reason} on NH65` });
      expect(res.status(), `${reason}: ${await res.text()}`).toBe(201);
      expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status, reason).toBe('ON_HOLD');
    }
    const { trip, driver, vijay, anita } = await portalTrip(request);
    for (const step of ['ARRIVED_PICKUP', 'LOADING_STARTED', 'LOADING_COMPLETED']) await driver.app.post(`/driver/trips/${trip.id}/steps`, { step });
    await driver.app.post(`/driver/trips/${trip.id}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() });
    const desk = await vijay.post(`/carrier/loads/${trip.id}/exceptions`, { reason: 'ACCIDENT', description: 'Minor collision', location: 'Zaheerabad' });
    expect(desk.status(), await desk.text()).toBe(201);
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('ON_HOLD');
    expect((await vijay.post(`/carrier/loads/${trip.id}/exceptions`, { reason: 'PICKUP_NOT_READY', description: 'x' })).status()).toBe(400);
  });
});
