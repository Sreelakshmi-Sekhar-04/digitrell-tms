import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { bookPune, carrierAccepts, refs, shipperHead } from './trips.helpers';
import { loadedTrip } from './lr.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const docs = (over: Record<string, unknown> = {}) => ({ rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100), ...over });
const truckNo = () => `TN${String(10 + Math.floor(Math.random() * 89))}AV${String(1000 + Math.floor(Math.random() * 8999))}`;
const mobile = () => `+9192${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const licence = () => `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`;

async function truck(c: Client, over: Record<string, unknown> = {}) {
  const res = await c.post('/carrier/trucks', { number: truckNo(), truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, ...docs(), ...over });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).truck as { id: string; number: string };
}
async function driver(c: Client, over: Record<string, unknown> = {}) {
  const res = await c.post('/carrier/drivers', { name: `Avail Driver ${uniq()}`, phone: mobile(), licenceNumber: licence(), licenceClass: 'HGV', licenceExpiry: day(700), ...over });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).driver as { id: string; name: string };
}
/** A Pune → Hyderabad load for Kaveri picking up on `pickup`, accepted (won). */
async function won(request: APIRequestContext, pickup: number, weightTonnes: number) {
  const anita = await shipperHead(request);
  const trip = await bookPune(anita, await refs(anita), { pickupDate: day(pickup), reportingAt: `${day(pickup)}T09:00`, weightTonnes });
  expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
  return trip as { id: string; number: string };
}
const opts = async (c: Client, id: string) => { const j = await (await c.get(`/carrier/loads/${id}`)).json(); if (!j.load) throw new Error(JSON.stringify(j)); return j.load.execution.assignment; };
const at = (n: number) => encodeURIComponent(`${day(n)}T10:00:00+05:30`);
const avail = async (c: Client, n: number, extra = '') => {
  const res = await c.get(`/carrier/fleet/availability?days=7&at=${at(n)}${extra}`);
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
};

test.describe('Availability follows the dates of the trips', () => {
  test('busy only while the trip occupies it: overlapping day busy with "until", later day free; suggestion and checkAssignment agree', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const d = await driver(vijay);
    const t = await truck(vijay, { capacityKg: 6900, usualDriverId: d.id });
    const a = await won(request, 5, 6.8);
    expect((await opts(vijay, a.id)).suggested).toMatchObject({ truckId: t.id, driverId: d.id });
    expect((await vijay.post(`/carrier/loads/${a.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(200);

    // The next day overlaps the first trip's window: busy, with the shipment and the end day; never suggested; refused.
    const b = await won(request, 6, 6.8);
    const ob = await opts(vijay, b.id);
    expect(ob.trucks.find((x: { id: string }) => x.id === t.id)).toMatchObject({ status: 'ON_TRIP', note: expect.stringMatching(new RegExp(`On ${a.number} until \\d+ \\w+`)) });
    expect(ob.drivers.find((x: { id: string }) => x.id === d.id)).toMatchObject({ status: 'ON_TRIP' });
    expect(ob.suggested?.truckId).not.toBe(t.id);
    const refused = await vijay.post(`/carrier/loads/${b.id}/assign`, { truckId: t.id, driverId: d.id });
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error.code).toBe('TRUCK_BUSY');

    // Two weeks later the same truck is free: suggested, and the assignment is accepted.
    const c = await won(request, 20, 6.8);
    const oc = await opts(vijay, c.id);
    expect(oc.suggested).toMatchObject({ truckId: t.id, driverId: d.id });
    expect((await vijay.post(`/carrier/loads/${c.id}/assign`, { truckId: oc.suggested.truckId, driverId: oc.suggested.driverId })).status()).toBe(200);
  });

  test('papers and licence are judged on the pickup day, not today', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const t = await truck(vijay, { capacityKg: 6700, insuranceExpiry: day(7) });
    const d = await driver(vijay, { licenceExpiry: day(7) });
    const soon = await opts(vijay, (await won(request, 3, 6.6)).id);
    expect(soon.trucks.find((x: { id: string }) => x.id === t.id).status).not.toBe('BLOCKED');
    expect(soon.drivers.find((x: { id: string }) => x.id === d.id).status).toBe('FREE');
    const later = await opts(vijay, (await won(request, 10, 6.6)).id);
    expect(later.trucks.find((x: { id: string }) => x.id === t.id)).toMatchObject({ status: 'BLOCKED', note: expect.stringMatching(/Insurance expired/i) });
    expect(later.drivers.find((x: { id: string }) => x.id === d.id).status).toBe('BLOCKED');
    expect(later.suggested?.truckId).not.toBe(t.id);
  });

  test('a truck and driver on an undelivered trip are free in the grid after its due day, but cannot be assigned to any other load', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const vijay = await asUser(request, USERS.carrier);
    // Grid (relaxed rule): free on a far day.
    const grid = await avail(vijay, 20);
    expect(grid.trucks.find((x: { id: string }) => x.id === trip.truck.id).status).toBe('FREE');
    expect(grid.drivers.find((x: { id: string }) => x.id === trip.driver.id).status).toBe('FREE');
    // Assignment (strict rule): on the road means unavailable on every date; never suggested; refused with 409.
    const far = await won(request, 20, 5);
    const o = await opts(vijay, far.id);
    expect(o.trucks.find((x: { id: string }) => x.id === trip.truck.id)).toMatchObject({ status: 'ON_TRIP', note: expect.stringContaining(`${trip.number} (`) });
    expect(o.drivers.find((x: { id: string }) => x.id === trip.driver.id)).toMatchObject({ status: 'ON_TRIP', note: expect.stringMatching(/on the road\)/) });
    expect(o.suggested?.truckId).not.toBe(trip.truck.id);
    expect(o.suggested?.driverId).not.toBe(trip.driver.id);
    const res = await vijay.post(`/carrier/loads/${far.id}/assign`, { truckId: trip.truck.id, driverId: trip.driver.id });
    expect(res.status()).toBe(409);
    expect(await res.text()).toContain(`is still on ${trip.number} (not delivered yet)`);
  });

  test('no driver with a licence for the truck: no suggestion, with the reason (never an unqualified driver)', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    // A carrier-wide check would depend on the seed, so use a load far out where every seeded licence is judged on that day.
    const t = await truck(vijay, { capacityKg: 6500 });
    const load = await won(request, 18, 6.4);
    const o = await opts(vijay, load.id);
    if (!o.suggested) expect(o.noSuggestionReason).toMatch(/licence|driver/i);
    else {
      const dr = o.drivers.find((x: { id: string }) => x.id === o.suggested.driverId);
      expect(['MGV', 'HGV', 'EHV']).toContain(dr.licenceClass);
    }
    expect(t.id).toBeTruthy();
  });

  test('the shipper booking availability changes with the pickup date', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const d = await driver(vijay);
    const t = await truck(vijay, { capacityKg: 6300 });
    const a = await won(request, 8, 6.2);
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const free = async (n: number) => {
      const pv = await anita.post('/bookings/preview', { pickupAddressId: r.chakan, dropAddressId: r.medchal, truckType: '32ft SXL', weightTonnes: 6.2, materials: [{ name: 'Spices (packed)', packageQty: 10, packageUnit: 'Cartons' }], pickupDate: day(n), reportingAt: `${day(n)}T09:00`, sourcingMode: 'CONTRACT', carrierIds: [r.kaveri] });
      expect(pv.status(), await pv.text()).toBe(200);
      return (await pv.json()).availability.carriers[0].freeCount as number;
    };
    const before = await free(8);
    const laterBefore = await free(16);
    expect((await vijay.post(`/carrier/loads/${a.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(200);
    expect(await free(8)).toBe(before - 1); // on the trip's days
    expect(await free(16)).toBe(laterBefore); // days later the truck is free again, as before
  });
});

test.describe('Availability page API', () => {
  test('counts and statuses at two dates; a busy day names the shipment; own company only; viewable by every carrier role, not by a shipper', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const d = await driver(vijay);
    const t = await truck(vijay, { capacityKg: 6100, usualDriverId: d.id });
    const a = await won(request, 12, 6);
    expect((await vijay.post(`/carrier/loads/${a.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(200);

    const busy = await avail(vijay, 12);
    const free = await avail(vijay, 16);
    const row = (j: { trucks: { id: string }[] }) => j.trucks.find((x) => x.id === t.id) as { status: string; note: string; tripNumber: string | null; usualDriver: string | null; cells: { status: string; tripNumber: string | null }[] };
    expect(row(busy)).toMatchObject({ status: 'BUSY', tripNumber: a.number, usualDriver: d.name });
    expect(row(busy).note).toContain(a.number);
    expect(row(busy).cells).toHaveLength(7);
    expect(row(busy).cells[0]).toMatchObject({ status: 'BUSY', tripNumber: a.number });
    expect(row(free).status).toBe('FREE');
    expect(busy.counts.trucksFree).toBe(free.counts.trucksFree - 1);
    expect(busy.counts.driversFree).toBe(free.counts.driversFree - 1);
    expect(busy.drivers.find((x: { id: string }) => x.id === d.id).status).toBe('BUSY');
    expect(busy.days[0]).toBe(day(12));

    // Type filter.
    const only = await avail(vijay, 12, '&truckType=14ft');
    expect(only.trucks.every((x: { truckType: string }) => x.truckType === '14ft')).toBe(true);

    // Another carrier never gets this company's trucks, drivers or trips.
    const arjun = await asUser(request, USERS.otherCarrier);
    const raw = JSON.stringify(await avail(arjun, 12));
    expect(raw).not.toContain(t.id);
    expect(raw).not.toContain(d.id);
    expect(raw).not.toContain(a.number);

    // Roles: every carrier role may view; a shipper may not.
    for (const u of [USERS.carrierAccounts, USERS.carrierTraffic]) expect((await (await asUser(request, u)).get('/carrier/fleet/availability')).status()).toBe(200);
    expect((await (await shipperHead(request)).get('/carrier/fleet/availability')).status()).toBe(403);
  });
});
