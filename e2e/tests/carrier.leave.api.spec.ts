import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { bookPune, carrierAccepts, refs, shipperHead } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;
const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const docs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };
const mobile = () => `+9188${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

async function fleet(c: Client, kg: number) {
  const d = (await (await c.post('/carrier/drivers', { name: `Leave Driver ${uniq()}`, phone: mobile(), licenceNumber: `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`, licenceClass: 'HGV', licenceExpiry: day(700) })).json()).driver as { id: string; name: string };
  const t = (await (await c.post('/carrier/trucks', { number: `TN${10 + Math.floor(Math.random() * 89)}LV${1000 + Math.floor(Math.random() * 8999)}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: kg, usualDriverId: d.id, ...docs })).json()).truck as { id: string; number: string };
  return { d, t };
}
async function won(request: APIRequestContext, pickup: number, weightTonnes: number) {
  const anita = await shipperHead(request);
  const trip = await bookPune(anita, await refs(anita), { pickupDate: day(pickup), reportingAt: `${day(pickup)}T09:00`, weightTonnes });
  expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
  return trip as { id: string; number: string };
}
const opts = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load.execution.assignment;
const leaveUrl = (id: string) => `/carrier/fleet/drivers/${id}/leave`;

test.describe('Driver leave API', () => {
  test('add, list, overlap, validation, cancel; roles; own company only', async ({ request }) => {
    const divya = await asUser(request, USERS.carrierTraffic); // traffic manager edits drivers
    const { d } = await fleet(divya, 4100);
    const add = await divya.post(leaveUrl(d.id), { from: day(10), to: day(12), reason: 'Family function' });
    expect(add.status(), await add.text()).toBe(201);
    const id = (await add.json()).leave.id as string;
    const list = (await (await divya.get(leaveUrl(d.id))).json()).leave;
    expect(list).toEqual([expect.objectContaining({ id, from: day(10), to: day(12), reason: 'Family function' })]);

    const overlap = await divya.post(leaveUrl(d.id), { from: day(12), to: day(14) });
    expect(overlap.status()).toBe(409);
    expect((await overlap.json()).error.code).toBe('LEAVE_OVERLAP');
    expect((await divya.post(leaveUrl(d.id), { from: day(20), to: day(19) })).status()).toBe(400);
    expect((await divya.post(leaveUrl(d.id), { from: day(20), to: day(21), reason: 'x'.repeat(201) })).status()).toBe(400);

    // Roles: everyone in the carrier views, only the traffic manager changes.
    const suresh = await asUser(request, USERS.carrierAccounts);
    expect((await suresh.get(leaveUrl(d.id))).status()).toBe(200);
    expect((await suresh.post(leaveUrl(d.id), { from: day(30), to: day(31) })).status()).toBe(403);
    expect((await suresh.delete(`${leaveUrl(d.id)}/${id}`)).status()).toBe(403);
    // Another carrier cannot see or change it.
    const arjun = await asUser(request, USERS.otherCarrier);
    expect((await arjun.get(leaveUrl(d.id))).status()).toBe(404);
    expect([403, 404]).toContain((await arjun.post(leaveUrl(d.id), { from: day(30), to: day(31) })).status());

    expect((await divya.delete(`${leaveUrl(d.id)}/${id}`)).status()).toBe(200);
    expect((await (await divya.get(leaveUrl(d.id))).json()).leave).toEqual([]);
    expect((await divya.post(leaveUrl(d.id), { from: day(10), to: day(12) })).status()).toBe(201); // free again after cancelling
  });

  test('two overlapping leave requests at once: one saved, one refused', async ({ request }) => {
    const divya = await asUser(request, USERS.carrierTraffic);
    const { d } = await fleet(divya, 4200);
    const [a, b] = await Promise.all([
      divya.post(leaveUrl(d.id), { from: day(40), to: day(42) }),
      divya.post(leaveUrl(d.id), { from: day(41), to: day(43) }),
    ]);
    expect([a.status(), b.status()].sort()).toEqual([201, 409]);
    expect((await (await divya.get(leaveUrl(d.id))).json()).leave).toHaveLength(1);
  });

  test('a driver assigned in those days: 409 with the trip numbers, saved only with force', async ({ request }) => {
    const divya = await asUser(request, USERS.carrierTraffic);
    const { d, t } = await fleet(divya, 4000);
    const trip = await won(request, 9, 3.9);
    expect((await divya.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(200);
    const res = await divya.post(leaveUrl(d.id), { from: day(9), to: day(10) });
    expect(res.status()).toBe(409);
    const body = (await res.json()).error;
    expect(body.code).toBe('DRIVER_HAS_TRIPS');
    expect(body.message).toContain(trip.number);
    expect((await divya.post(leaveUrl(d.id), { from: day(9), to: day(10), force: true })).status()).toBe(201);
  });

  test('a driver on leave is skipped by the suggestion, refused on assign, and shows as On leave on the availability page', async ({ request }) => {
    const divya = await asUser(request, USERS.carrierTraffic);
    const { d, t } = await fleet(divya, 3900);
    const trip = await won(request, 14, 3.8);
    expect((await opts(divya, trip.id)).suggested).toMatchObject({ truckId: t.id, driverId: d.id });
    expect((await divya.post(leaveUrl(d.id), { from: day(13), to: day(15), reason: 'Leave' })).status()).toBe(201);
    const o = await opts(divya, trip.id);
    expect(o.suggested?.driverId).not.toBe(d.id);
    expect(o.drivers.find((x: { id: string }) => x.id === d.id)).toMatchObject({ status: 'LEAVE', note: expect.stringMatching(/On leave \d+ \w+–\d+ \w+/) });
    const refused = await divya.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: d.id });
    expect(refused.status()).toBe(409);
    const err = (await refused.json()).error;
    expect(err.code).toBe('DRIVER_ON_LEAVE');
    expect(err.message).toContain(d.name);
    const av = await (await divya.get(`/carrier/fleet/availability?days=7&at=${encodeURIComponent(`${day(14)}T10:00:00+05:30`)}`)).json();
    const row = av.drivers.find((x: { id: string }) => x.id === d.id);
    expect(row).toMatchObject({ status: 'LEAVE', note: expect.stringContaining('On leave until') });
    expect(row.cells[2].status).toBe('FREE'); // day 16: back
    // Another day, leave over: suggested again.
    const later = await won(request, 19, 3.8);
    expect((await opts(divya, later.id)).suggested).toMatchObject({ driverId: d.id });
  });
});
