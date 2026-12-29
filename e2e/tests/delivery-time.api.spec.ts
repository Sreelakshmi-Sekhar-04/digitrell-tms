import { spawn } from 'child_process';
import path from 'path';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { LOC, USERS, asUser, uniq } from './helpers';
import { awardedTrip, bookPune, carrierAccepts, carrierPasses, integration, ownLane, refs, reportAt, shipperHead, tomorrow } from './trips.helpers';
import { freshFleet } from './lr.helpers';
import { addDriver, addTruck, busyTrip, dbJson } from './fleet.helpers';
import { freshShipper, homeOf, tripOnTheRoad, tripsInView } from './home.helpers';
import { HEAD, csvFile } from './bulk.helpers';

/**
 * The shipper sets the expected delivery time (Trip.promisedEta, returned as expectedDeliveryAt). Carriers and drivers
 * only report arrival times (`eta`); no step of theirs changes the shipper's time. Missing, the server suggests
 * reporting day + transit days at 18:00 India time.
 */
const plus = (day: string, n: number) => new Date(Date.parse(day) + n * 86400_000).toISOString().slice(0, 10);
const iso = (day: string, time = '18:00') => new Date(`${day}T${time}:00+05:30`).toISOString();
type N = { kind: string; tripId: string | null; title: string };
type Client = Awaited<ReturnType<typeof asUser>>;
const notices = async (c: { get(p: string): Promise<{ json(): Promise<any> }> }, tripId: string) =>
  ((await (await c.get('/notifications')).json()).notifications as N[]).filter((n) => n.tripId === tripId);
const json = async (res: { status(): number; text(): Promise<string>; json(): Promise<any> }, code = 200) => {
  expect(res.status(), await res.text()).toBe(code);
  return res.json();
};
const tripOf = async (c: Client, id: string) => (await json(await c.get(`/trips/${id}`))).trip;

/** A Kaveri driver with a login and a truck. */
async function driverApp(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const f = await freshFleet(request);
  const { invitePath, phone } = await json(await vijay.post(`/carrier/drivers/${f.driver.id}/invite`), 201);
  await json(await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: 'Driver@1234' } }));
  const { token } = await json(await request.post(`${API_URL}/auth/login`, { data: { phone, password: 'Driver@1234' } }));
  const headers = { Authorization: `Bearer ${token}` };
  return {
    ...f,
    vijay,
    get: (p: string) => request.get(`${API_URL}${p}`, { headers }),
    post: (p: string, data?: unknown) => request.post(`${API_URL}${p}`, { headers, data }),
  };
}

test.describe('Expected delivery time', () => {
  test('booking: suggested when missing, the given one kept, checked against the pickup and a 30-day limit', async ({ request }) => {
    const anita = await shipperHead(request);
    const own = await ownLane(anita, 1);
    const body = { ...own.booking, pickupDate: tomorrow(), reportingAt: reportAt() };
    const suggested = iso(plus(tomorrow(), 1)); // one transit day on the contract line

    expect(await json(await anita.post('/bookings/preview', body))).toMatchObject({ expectedDeliveryAt: suggested, deliverySuggested: true });
    const q = new URLSearchParams({ pickupAddressId: body.pickupAddressId, dropAddressId: body.dropAddressId, truckType: body.truckType, pickupDate: body.pickupDate, reportingAt: body.reportingAt });
    expect((await json(await anita.get(`/bookings/lane-info?${q}`))).suggestedDeliveryAt).toBe(suggested);

    const mine = `${plus(tomorrow(), 3)}T11:30`;
    expect(await json(await anita.post('/bookings/preview', { ...body, expectedDeliveryAt: mine }))).toMatchObject({ expectedDeliveryAt: iso(plus(tomorrow(), 3), '11:30'), deliverySuggested: false });
    for (const bad of [reportAt(), `${tomorrow()}T08:00`, `${plus(tomorrow(), 31)}T18:00`, 'soon'])
      for (const path of ['/bookings/preview', '/bookings']) {
        const { error } = await json(await anita.post(path, { ...body, expectedDeliveryAt: bad }), 400);
        expect(error.fields.expectedDeliveryAt, `${path} ${bad}`).toBeTruthy();
      }

    const trip = (await json(await anita.post('/bookings', { ...body, expectedDeliveryAt: mine }), 201)).trip;
    expect(trip.expectedDeliveryAt).toBe(iso(plus(tomorrow(), 3), '11:30'));
    expect((await tripOf(anita, trip.id)).expectedDeliveryAt).toBe(trip.expectedDeliveryAt);
  });

  test('edit: a new pickup date moves it by the same amount unless a new one is given', async ({ request }) => {
    const anita = await shipperHead(request);
    const own = await ownLane(anita, 1);
    const trip = (await json(await anita.post('/bookings', { ...own.booking, pickupDate: tomorrow(), reportingAt: reportAt() }), 201)).trip;

    await json(await anita.patch(`/trips/${trip.id}`, { pickupDate: plus(tomorrow(), 2) }));
    expect((await tripOf(anita, trip.id)).expectedDeliveryAt).toBe(iso(plus(tomorrow(), 3)));
    await json(await anita.patch(`/trips/${trip.id}`, { pickupDate: plus(tomorrow(), 3), expectedDeliveryAt: `${plus(tomorrow(), 8)}T12:00` }));
    expect((await tripOf(anita, trip.id)).expectedDeliveryAt).toBe(iso(plus(tomorrow(), 8), '12:00'));
    const { error } = await json(await anita.patch(`/trips/${trip.id}`, { expectedDeliveryAt: `${tomorrow()}T18:00` }), 400);
    expect(error.fields.expectedDeliveryAt).toContain('after the pickup');

    // A time given explicitly wins over moving it with the pickup, also when it is the old one.
    await json(await anita.patch(`/trips/${trip.id}`, { pickupDate: plus(tomorrow(), 4), expectedDeliveryAt: `${plus(tomorrow(), 8)}T12:00` }));
    expect((await tripOf(anita, trip.id)).expectedDeliveryAt).toBe(iso(plus(tomorrow(), 8), '12:00'));
    // The chat's edit card shows the time that will be saved, moved with the pickup.
    const said = await json(await anita.post('/assistant/messages', { message: `edit: trip=${trip.number}; pickupDate=${plus(tomorrow(), 5)}` }));
    expect(said.action.lines).toContainEqual({ label: 'Expected delivery', value: `${plus(tomorrow(), 8)} 12:00 → ${plus(tomorrow(), 9)} 12:00` });

    // The audit keeps the old and the new value.
    const rows = dbJson<{ data: { expectedDeliveryAt?: { from: string; to: string } } }[]>(`out(await p.auditLog.findMany({ where: { tripId: '${trip.id}', action: 'BOOKING_EDITED' }, orderBy: { createdAt: 'asc' }, select: { data: true } }));`);
    expect(rows[0]!.data.expectedDeliveryAt).toEqual({ from: iso(plus(tomorrow(), 1)), to: iso(plus(tomorrow(), 3)) });
    expect(rows[1]!.data.expectedDeliveryAt).toEqual({ from: iso(plus(tomorrow(), 3)), to: iso(plus(tomorrow(), 8), '12:00') });
  });

  test('carrier and driver see it and never change it: no ETA at Loaded, a late arrival needs a reason', async ({ request }) => {
    const anita = await shipperHead(request);
    const d = await driverApp(request);
    const day = plus(tomorrow(), 3);
    const promised = iso(day);
    const booked = await bookPune(anita, await refs(anita), { expectedDeliveryAt: `${day}T18:00` });
    // Before accepting.
    expect((await json(await d.vijay.get(`/carrier/loads/${booked.id}`))).load.expectedDeliveryAt).toBe(promised);
    await json(await carrierAccepts(request, booked.number, booked.offeredTo.id));
    await json(await d.vijay.post(`/carrier/loads/${booked.id}/assign`, { truckId: d.truck.id, driverId: d.driver.id }));
    await json(await d.vijay.post(`/carrier/loads/${booked.id}/lr`, {}));
    const base = `/driver/trips/${booked.id}`;
    expect((await json(await d.get(base))).trip.expectedDeliveryAt).toBe(promised);

    // The shipper moves it after award: the carrier and the driver are told.
    const moved = plus(day, 1);
    await json(await anita.patch(`/trips/${booked.id}`, { expectedDeliveryAt: `${moved}T18:00` }));
    expect((await notices(d.vijay, booked.id)).some((n) => n.title.includes('expected delivery'))).toBe(true);
    expect((await notices(d, booked.id)).some((n) => n.title.includes('delivery now due'))).toBe(true);

    await json(await d.post(`${base}/events`, { type: 'REACHED_PICKUP', location: 'Chakan' }));
    await json(await d.post(`${base}/events`, { type: 'LOADED' }));
    expect(await tripOf(anita, booked.id)).toMatchObject({ status: 'IN_TRANSIT', expectedDeliveryAt: iso(moved), eta: null });

    const late = iso(plus(moved, 1), '10:00');
    expect((await json(await d.post(`${base}/events`, { type: 'LOCATION', location: 'Solapur', eta: late }), 422)).error.code).toBe('REASON_REQUIRED');
    const reasons = (await json(await d.get(base))).trip;
    expect(reasons.eta).toBeNull();
    await json(await d.post(`${base}/events`, { type: 'LOCATION', location: 'Solapur', eta: late, reason: { category: 'OTHER', note: 'Road closed' } }));
    // The shipper sees both.
    expect(await tripOf(anita, booked.id)).toMatchObject({ expectedDeliveryAt: iso(moved), eta: late });
  });

  test('a shipment booked without one gets the suggestion when Loaded is recorded, marked as the system’s', async ({ request }) => {
    const anita = await shipperHead(request);
    const d = await driverApp(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    // Without transit days of the assigned carrier's own, the default counts: never another carrier's terms or trips.
    dbJson(`await p.quote.updateMany({ where: { tripId: '${trip.id}' }, data: { transitDays: null, rateCardLineId: null } }); out(1);`);
    await json(await d.vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: d.truck.id, driverId: d.driver.id }));
    await json(await d.vijay.post(`/carrier/loads/${trip.id}/lr`, {}));
    dbJson(`await p.trip.update({ where: { id: '${trip.id}' }, data: { promisedEta: null } }); out(1);`);
    await json(await d.post(`/driver/trips/${trip.id}/events`, { type: 'REACHED_PICKUP' }));
    expect((await tripOf(anita, trip.id)).expectedDeliveryAt).toBeNull();
    const reported = iso(plus(tomorrow(), 20), '10:00');
    await json(await d.post(`/driver/trips/${trip.id}/events`, { type: 'LOADED', eta: reported }));
    const after = await tripOf(anita, trip.id);
    expect(after.eta).toBe(reported);
    expect(after.expectedDeliveryAt).toBe(iso(plus(tomorrow(), 2)));
    const audit = dbJson<{ actor: string }[]>(`out(await p.auditLog.findMany({ where: { tripId: '${trip.id}', action: 'DELIVERY_TIME_SUGGESTED' }, select: { actor: true } }));`);
    expect(audit).toEqual([{ actor: 'system' }]);
  });

  test('chat card: an Expected delivery line that follows the pickup time unless the user set it', async ({ request }) => {
    const anita = await shipperHead(request);
    const own = await ownLane(anita, 1);
    const addresses = (await json(await anita.get('/addresses'))).addresses as { id: string; name: string; city: string }[];
    const at = (id: string) => addresses.filter((a) => a.id === id).map((a) => `${a.name}, ${a.city}`)[0]!;
    const card = async (pickupDay: string, extra: Record<string, string> = {}) =>
      json(
        await anita.post('/assistant/guide/booking', {
          quick: true,
          values: { pickup: at(own.booking.pickupAddressId), drop: at(own.booking.dropAddressId), material: 'Rice bags', weight: '7', weightUnit: 'tonnes', truckType: '19ft', pickupDate: pickupDay, reportingAt: `${pickupDay}T09:00`, ...extra },
        }),
      ) as Promise<{ action: { id: string; lines: { label: string; value: string }[] } }>;
    const line = (c: Awaited<ReturnType<typeof card>>) => c.action.lines.find((l) => l.label === 'Expected delivery')?.value;

    expect(line(await card(tomorrow()))).toBe(`${plus(tomorrow(), 1)} 18:00 (suggested)`);
    expect(line(await card(plus(tomorrow(), 2)))).toBe(`${plus(tomorrow(), 3)} 18:00 (suggested)`);
    const mine = await card(plus(tomorrow(), 2), { expectedDeliveryAt: `${plus(tomorrow(), 5)}T09:30` });
    expect(line(mine)).toBe(`${plus(tomorrow(), 5)} 09:30`);
    const { result } = await json(await anita.post(`/assistant/actions/${mine.action.id}/confirm`));
    expect((await tripOf(anita, result.tripId)).expectedDeliveryAt).toBe(iso(plus(tomorrow(), 5), '09:30'));
  });

  test('bulk upload takes an Expected delivery column and suggests when it is blank', async ({ request }) => {
    const anita = await shipperHead(request);
    const own = await ownLane(anita, 1);
    const addresses = (await json(await anita.get('/addresses'))).addresses as { id: string; name: string }[];
    const name = (id: string) => addresses.find((a) => a.id === id)!.name;
    const tag = `ED-${Date.now()}`;
    const row = (ref: string, delivery: string) => [ref, name(own.booking.pickupAddressId), name(own.booking.dropAddressId), tomorrow(), '19ft', 'Rice bags', 10, 'Cartons', '', '', '', '', 'No', 7, '', '', delivery];
    const file = csvFile(HEAD.bookings, [row(`${tag}-1`, `${plus(tomorrow(), 4)} 15:00`), row(`${tag}-2`, '')]);
    const done = await json(await anita.upload('/bookings/bulk/import', file));
    expect(done.summary.created).toBe(2);
    const times = [];
    for (const r of done.rows as { ref: string }[]) times.push((await tripOf(anita, r.ref)).expectedDeliveryAt);
    expect(times).toEqual([iso(plus(tomorrow(), 4), '15:00'), iso(plus(tomorrow(), 1))]);
  });
});

/** A route of its own with one contract line (one transit day) per carrier made. */
async function route(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const letters = () => 'D' + Array.from({ length: 7 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
  const [o, d] = [letters(), letters()];
  const addr = async (city: string, kind: string) => (await json(await anita.post('/addresses', { ...LOC, name: `Hold ${uniq()}`, city, line1: 'Test road', kind }), 201)).address as { id: string; name: string };
  const pickup = await addr(o, 'PICKUP');
  const drop = await addr(d, 'DROP');
  const carrier = async (label: string) => {
    const c = (await json(await anita.post('/carriers', { name: `${label} ${uniq()}`, phone: `9${Math.floor(100000000 + Math.random() * 899999999)}` }), 201)).carrier as { id: string; name: string };
    await anita.put(`/rate-cards/${c.id}`, { lines: [{ origin: o, destination: d, truckType: '32ft MXL', rate: 20000, transitDays: 1 }] });
    return c;
  };
  return { anita, o, d, pickup, drop, carrier };
}

/**
 * Another transaction locks the trip row, then writes `data` and commits two seconds later. Resolves once the row is
 * locked, to a promise of the commit, so the request made next meets the lock.
 */
async function holdAndWrite(tripId: string, data: string) {
  const code = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.$transaction(async(t)=>{await t.$queryRawUnsafe('SELECT id FROM "Trip" WHERE id = $1 FOR UPDATE','${tripId}');console.log('locked');await new Promise(r=>setTimeout(r,2000));await t.trip.update({where:{id:'${tripId}'},data:{${data}}})},{timeout:10000}).finally(()=>p.$disconnect())`;
  const other = spawn('node', ['-e', code], { cwd: path.join(__dirname, '..', '..', 'backend'), env: { ...process.env, DATABASE_URL: testDatabaseUrl() } });
  const done = new Promise((resolve) => other.on('exit', resolve));
  await new Promise((resolve) => other.stdout.once('data', resolve));
  return { then: (ok: () => void) => void done.then(ok) };
}

test.describe('Carriers are free until the delivery time', () => {
  const day = (n: number) => plus(tomorrow(), n - 1);

  test('a truck free on the pickup days but busy before the delivery date is not offered; the weight is not blamed', async ({ request }) => {
    const r = await route(request);
    const big = await r.carrier('Big Busy Later');
    const small = await r.carrier('Small Free');
    const t = addTruck(big.id);
    const d = addDriver(big.id);
    addTruck(small.id, '32ft MXL', 7000);
    addDriver(small.id);
    busyTrip(USERS.shipperHead.email, big.id, t.id, d.id, day(8));
    const body = { pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, pickupDate: day(3), reportingAt: `${day(3)}T09:00`, truckType: '32ft MXL', materials: [{ name: 'Rice bags', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 14, sourcingMode: 'BROADCAST' };
    const info = async (extra: Record<string, string>) =>
      json(await r.anita.get(`/bookings/lane-info?${new URLSearchParams({ pickupAddressId: body.pickupAddressId, dropAddressId: body.dropAddressId, truckType: body.truckType, pickupDate: body.pickupDate, weightTonnes: '14', ...extra })}`));

    expect((await info({})).contract.carriers.map((c: { id: string }) => c.id)).toEqual([big.id]);
    const long = { expectedDeliveryAt: `${day(9)}T18:00` };
    const held = await info(long);
    expect(held.contract.carriers).toEqual([]);
    expect(held.unavailable.field).toBeUndefined();
    expect(held.unavailable.message).toContain('your delivery date');
    for (const path of ['/bookings/preview', '/bookings'])
      for (const extra of [{}, { sourcingMode: 'CONTRACT', carrierIds: [big.id] }]) {
        const { error } = await json(await r.anita.post(path, { ...body, ...long, ...extra }), 409);
        expect(error.code).toBe('NO_FREE_CARRIER');
        expect(error.message).toContain('your delivery date');
        expect(error.message).not.toContain('too heavy');
        expect(error.fields.expectedDeliveryAt).toBeTruthy();
        expect(error.fields.weightTonnes).toBeUndefined();
      }
    // The chat card says the same.
    const card = await json(
      await r.anita.post('/assistant/guide/booking', {
        quick: true,
        values: { pickup: `${r.pickup.name}, ${r.o}`, drop: `${r.drop.name}, ${r.d}`, material: 'Rice bags', weight: '14', weightUnit: 'tonnes', truckType: '32ft MXL', pickupDate: day(3), reportingAt: `${day(3)}T09:00`, expectedDeliveryAt: `${day(9)}T18:00` },
      }),
    );
    expect(card.action).toBeFalsy();
    expect(card.error).toContain('your delivery date');
    // A delivery date before the busy days is fine.
    await json(await r.anita.post('/bookings/preview', { ...body, expectedDeliveryAt: `${day(6)}T18:00` }));
  });

  test('offered for a long delivery, the carrier accepts and can assign; a later date no carrier can hold is refused', async ({ request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const f = await freshFleet(request);
    const refsNow = await refs(anita);
    const trip = await bookPune(anita, refsNow, { sourcingMode: 'CONTRACT', carrierIds: [refsNow.kaveri], expectedDeliveryAt: `${plus(tomorrow(), 4)}T18:00` });
    await json(await carrierAccepts(request, trip.number, refsNow.kaveri));
    await json(await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id }));

    const r = await route(request);
    const c = await r.carrier('Only One');
    const t = addTruck(c.id);
    const d = addDriver(c.id);
    // Busy for another shipper, so this one has never worked with the carrier.
    busyTrip(freshShipper().user.email, c.id, t.id, d.id, day(8));
    const open = (await json(await r.anita.post('/bookings', { pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, pickupDate: day(3), reportingAt: `${day(3)}T09:00`, truckType: '32ft MXL', materials: [{ name: 'Rice bags', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 14, sourcingMode: 'CONTRACT', carrierIds: [c.id] }), 201)).trip;
    const later = () => r.anita.patch(`/trips/${open.id}`, { expectedDeliveryAt: `${day(9)}T18:00` });
    // Never worked with: neither the carrier nor its trucks are spoken of.
    const neutral = (await json(await later(), 409)).error;
    expect(neutral.code).toBe('DELIVERY_DATE_REFUSED');
    expect(neutral.message).not.toMatch(/truck|driver|carrier|Only One/i);
    // Worked with (another shipment carries it): the reason is said.
    const other = (await json(await r.anita.post('/bookings', { pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, pickupDate: day(14), reportingAt: `${day(14)}T09:00`, truckType: '32ft MXL', materials: [{ name: 'Rice bags', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 14, sourcingMode: 'CONTRACT', carrierIds: [c.id] }), 201)).trip;
    dbJson(`await p.trip.update({ where: { id: '${other.id}' }, data: { carrierId: '${c.id}', status: 'CLOSED' } }); out(1);`);
    const said = (await json(await later(), 409)).error;
    expect(said.code).toBe('NO_FREE_CARRIER');
    expect(said.message).toContain('None of the carriers asked has a free 32ft MXL and driver until that date.');
    expect((await tripOf(r.anita, open.id)).expectedDeliveryAt).toBe(iso(day(4)));
  });

  test('the carrier chat asks for a reason when the arrival is late, and Loaded without an ETA asks none', async ({ request }) => {
    const anita = await shipperHead(request);
    const d = await driverApp(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    await json(await d.vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: d.truck.id, driverId: d.driver.id }));
    await json(await d.vijay.post(`/carrier/loads/${trip.id}/lr`, {}));
    await json(await d.vijay.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' }));
    const say = async (message: string) => json(await d.vijay.post('/assistant/messages', { message }));
    const loaded = await say(`ADD_TRIP_EVENT: number=${trip.number}; step=LOADED`);
    expect(loaded.action.lines.map((l: { label: string }) => l.label)).not.toContain('Reason');
    await json(await d.vijay.post(`/assistant/actions/${loaded.action.id}/confirm`));

    const late = `${plus(tomorrow(), 12)}T10:00`;
    const asked = await say(`ADD_TRIP_EVENT: number=${trip.number}; step=LOCATION; location=Solapur; eta=${late}`);
    expect(asked.action).toBeFalsy();
    expect(asked.reply).toContain('Pick a reason');
    const card = await say(`ADD_TRIP_EVENT: number=${trip.number}; step=LOCATION; location=Solapur; eta=${late}; reasonCategory=TRAFFIC; reasonNote=Jam`);
    expect(card.action.lines).toContainEqual({ label: 'Reason', value: 'Traffic · Jam' });
    await json(await d.vijay.post(`/assistant/actions/${card.action.id}/confirm`));
    expect((await tripOf(anita, trip.id)).eta).toBe(iso(plus(tomorrow(), 12), '10:00'));
    const reasons = dbJson<{ category: string }[]>(`out(await p.tripReason.findMany({ where: { tripId: '${trip.id}' }, select: { category: true } }));`);
    expect(reasons).toEqual([{ category: 'TRAFFIC' }]);
  });

  test('an edit waits for a delivery being recorded and is then refused', async ({ request }) => {
    const anita = await shipperHead(request);
    const own = await ownLane(anita, 1);
    const trip = (await json(await anita.post('/bookings', { ...own.booking, pickupDate: tomorrow(), reportingAt: reportAt() }), 201)).trip;
    const done = await holdAndWrite(trip.id, 'deliveredAt: new Date()');
    const res = await anita.patch(`/trips/${trip.id}`, { expectedDeliveryAt: `${plus(tomorrow(), 5)}T18:00` });
    await done;
    expect((await json(res, 409)).error.code).toBe('LOCKED');
  });

  test('a carrier sees the delivery time only while its offer is open or the load is its own', async ({ request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const trip = await bookPune(anita, await refs(anita));
    const seen = async () => (await json(await vijay.get(`/carrier/loads/${trip.id}`))).load.expectedDeliveryAt;
    expect(await seen()).toBeTruthy();
    await json(await carrierPasses(request, trip.number, trip.offeredTo.id));
    expect(await seen()).toBeNull();
  });
});

test.describe('Row locks and the reported arrival', () => {
  test('cancel and extend wait for the trip row and act on what was committed', async ({ request }) => {
    const anita = await shipperHead(request);
    const own = await ownLane(anita, 1);
    const fresh = async () => (await json(await anita.post('/bookings', { ...own.booking, pickupDate: tomorrow(), reportingAt: reportAt() }), 201)).trip;

    const a = await fresh();
    let done = await holdAndWrite(a.id, "status: 'CANCELLED'");
    const cancel = await anita.post(`/trips/${a.id}/cancel`, { reason: 'ORDER_CANCELLED' });
    await done;
    expect(cancel.status(), await cancel.text()).toBe(409);

    const b = await fresh();
    done = await holdAndWrite(b.id, "status: 'CANCELLED'");
    const extend = await anita.post(`/trips/${b.id}/extend`, { hours: 2 });
    await done;
    expect(extend.status(), await extend.text()).toBe(409);
  });

  test('the suggestion at Loaded never overwrites a delivery time saved meanwhile, and is then not audited', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await awardedTrip(request, anita, await refs(anita));
    expect((await integration.truck(request, trip.number)).status()).toBe(200);
    dbJson(`await p.trip.update({ where: { id: '${trip.id}' }, data: { promisedEta: null } }); out(1);`);
    const saved = iso(plus(tomorrow(), 6), '12:00');
    const done = await holdAndWrite(trip.id, `promisedEta: new Date('${saved}')`);
    const loaded = await integration.event(request, trip.number, 'LOADED', {});
    await done;
    expect(loaded.status(), await loaded.text()).toBe(200);
    expect((await tripOf(anita, trip.id)).expectedDeliveryAt).toBe(saved);
    expect(dbJson<number>(`out(await p.auditLog.count({ where: { tripId: '${trip.id}', action: 'DELIVERY_TIME_SUGGESTED' } }));`)).toBe(0);
  });

  test('a reported arrival after the delivery time is at risk, with the reason; the card count equals its list', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const late = await tripOnTheRoad(request, anita, r, 'moving');
    const past = await tripOnTheRoad(request, anita, r, 'delayed');
    expect((await tripsInView(anita, 'at_risk')).trips.map((t) => t.id)).not.toContain(late.id);
    for (const t of [late, past])
      dbJson(`const t = await p.trip.findUnique({ where: { id: '${t.id}' } }); await p.trip.update({ where: { id: t.id }, data: { eta: new Date(Math.max(t.promisedEta.getTime(), Date.now()) + 3600000) } }); out(1);`);

    const view = await tripsInView(anita, 'at_risk');
    expect(view.trips.map((t) => t.id)).toContain(late.id);
    expect(view.trips.map((t) => t.id)).not.toContain(past.id);
    expect((await homeOf(anita)).today.atRisk).toBe(view.total);
    expect((await tripOf(anita, late.id)).riskReason).toBe('reported arrival is after the expected delivery time');
    expect((await tripOf(anita, past.id)).riskReason).toBe('past the expected delivery time');
  });
});
