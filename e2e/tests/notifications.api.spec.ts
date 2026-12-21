import { expect, test } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { deliveredByCarrier, freshFleet } from './lr.helpers';
import { awardedTrip, book, carrierAccepts, carrierPasses, refs } from './trips.helpers';

type N = { id: string; kind: string; tripId: string | null; title: string; body?: string | null; read: boolean; createdAt: string };
type Client = Awaited<ReturnType<typeof asUser>>;
const PRIYA = { email: 'priya@sunrisefoods.test', password: 'Shipper@123' };
const list = async (c: Client) => (await (await c.get('/notifications')).json()) as { notifications: N[]; unreadCount: number };
const text = (n: N) => `${n.title} ${n.body ?? ''}`;
const forTrip = (l: { notifications: N[] }, tripId: string, number: string) => l.notifications.filter((n) => n.tripId === tripId || text(n).includes(number));

test.describe('Shipper notifications API', () => {
  test('a carrier accept notifies every active user of the shipper company, and nobody else', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r);
    const people = [anita, await asUser(request, USERS.shipperExec), await asUser(request, PRIYA)];
    const meera = await asUser(request, USERS.otherShipper);
    const before = await Promise.all([...people, meera].map(list));

    expect((await carrierAccepts(request, trip.number, r.deccan)).status()).toBe(200);

    for (const [i, c] of people.entries()) {
      const l = await list(c);
      const mine = forTrip(l, trip.id, trip.number);
      expect(mine, `user ${i}`).toHaveLength(1);
      expect(text(mine[0])).toContain(`Deccan Freight Carriers accepted ${trip.number} (Chennai → Bengaluru) at ₹43,800`);
      expect(mine[0]).toMatchObject({ tripId: trip.id, read: false });
      expect(l.unreadCount).toBe(before[i].unreadCount + 1);
    }
    // Another company sees nothing about it, and its count does not move.
    const theirs = await list(meera);
    expect(forTrip(theirs, trip.id, trip.number)).toEqual([]);
    expect(theirs.unreadCount).toBe(before[3].unreadCount);
  });

  test('reading is per user: mark one read, the others stay unread; read-all clears only my own', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const karthik = await asUser(request, USERS.shipperExec);
    const r = await refs(anita);
    const a = await book(anita, r);
    const b = await book(anita, r);
    await carrierAccepts(request, a.number, r.deccan);
    await carrierAccepts(request, b.number, r.deccan);

    const start = await list(anita);
    const mineA = forTrip(start, a.id, a.number)[0];
    const read = await anita.post(`/notifications/${mineA.id}/read`);
    expect(read.status()).toBe(200);
    const after = await list(anita);
    expect(after.unreadCount).toBe(start.unreadCount - 1);
    expect(forTrip(after, a.id, a.number)[0].read).toBe(true);
    expect((await anita.post(`/notifications/${mineA.id}/read`)).status()).toBe(200); // reading twice is harmless
    expect((await list(anita)).unreadCount).toBe(start.unreadCount - 1);

    // Karthik's copy of the same event is untouched, and he cannot read or mark Anita's.
    const kStart = await list(karthik);
    expect(forTrip(kStart, a.id, a.number)[0].read).toBe(false);
    expect((await karthik.post(`/notifications/${mineA.id}/read`)).status()).toBe(404);
    expect((await asUser(request, USERS.otherShipper).then((m) => m.post(`/notifications/${mineA.id}/read`))).status()).toBe(404);
    expect((await karthik.post('/notifications/not-a-real-id/read')).status()).toBe(404);

    expect((await anita.post('/notifications/read-all')).status()).toBe(200);
    expect((await list(anita)).unreadCount).toBe(0);
    expect((await list(karthik)).unreadCount).toBe(kStart.unreadCount);
  });

  test('"No carrier accepted" notifies the shipper when the offers run out', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r);
    await carrierPasses(request, trip.number, r.deccan);
    await carrierPasses(request, trip.number, r.kaveri);
    // Each pass is told (OFFER_PASSED); "no carrier accepted" comes only when the last one has answered.
    expect(forTrip(await list(anita), trip.id, trip.number).map((n) => n.kind)).toEqual(['OFFER_PASSED', 'OFFER_PASSED']);
    await carrierPasses(request, trip.number, r.northstar);
    const mine = forTrip(await list(anita), trip.id, trip.number).filter((n) => n.kind === 'OFFERS_EXHAUSTED');
    expect(mine).toHaveLength(1);
    expect(text(mine[0])).toContain(`No carrier accepted ${trip.number}`);
    expect(mine[0].tripId).toBe(trip.id);
  });

  test('a passed offer is told as one OFFER_PASSED notice; the list is capped and newest first; sign-in is required', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r);
    await carrierPasses(request, trip.number, r.deccan);
    expect(forTrip(await list(anita), trip.id, trip.number).map((n) => n.kind)).toEqual(['OFFER_PASSED']);
    const l = await list(anita);
    expect(l.notifications.length).toBeLessThanOrEqual(30);
    const times = l.notifications.map((n) => +new Date(n.createdAt));
    expect(times).toEqual([...times].sort((x, y) => y - x));

    const anon = await request.get(`${API_URL}/notifications`);
    expect(anon.status()).toBe(401);
  });
});

test.describe('Shipper bells: truck assigned and POD accepted automatically', () => {
  test('truck assigned, then changed: shipper users get the bell, another company does not', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    const f1 = await freshFleet(request);
    const eta = new Date(Date.now() + 6 * 3600_000).toISOString();
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f1.truck.id, driverId: f1.driver.id, pickupEta: eta })).status()).toBe(200);

    const first = forTrip(await list(anita), trip.id, trip.number).filter((n) => n.kind === 'TRUCK_ASSIGNED');
    expect(first).toHaveLength(1);
    expect(first[0].title).toMatch(new RegExp(`^${trip.number} truck assigned: `));
    expect(first[0].body).toContain(f1.driver.name);
    expect(first[0].body).toContain('pickup');
    expect(text(first[0])).not.toMatch(/₹|margin|vendor/i);
    expect(forTrip(await list(await asUser(request, USERS.shipperExec)), trip.id, trip.number).some((n) => n.kind === 'TRUCK_ASSIGNED')).toBe(true);
    expect(forTrip(await list(meera), trip.id, trip.number)).toHaveLength(0);

    const f2 = await freshFleet(request);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f2.truck.id, driverId: f2.driver.id })).status()).toBe(200);
    const changed = forTrip(await list(anita), trip.id, trip.number).filter((n) => n.kind === 'TRUCK_CHANGED');
    expect(changed).toHaveLength(1);
    expect(changed[0].title).toMatch(new RegExp(`^${trip.number} truck changed: `));
    expect(changed[0].body).toContain(f2.driver.name);
    expect(forTrip(await list(meera), trip.id, trip.number)).toHaveLength(0);
  });

  test('a clean POD sends the auto-accept bell; a POD with remarks does not', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const divya = await asUser(request, USERS.carrierTraffic);
    const r = await refs(anita);

    const clean = await deliveredByCarrier(request, anita, r);
    expect((await divya.post(`/carrier/loads/${clean.id}/pod`, { lrNumber: clean.lrNumber })).status()).toBe(200);
    const bells = forTrip(await list(anita), clean.id, clean.number).filter((n) => n.kind === 'POD_AUTO_ACCEPTED');
    expect(bells).toHaveLength(1);
    expect(bells[0].title).toBe(`POD accepted automatically for ${clean.number}`);
    expect(bells[0].body).toBe("LR matched, no remarks or damage. Ready for the carrier's invoice.");
    expect(bells[0].tripId).toBe(clean.id);
    expect(forTrip(await list(meera), clean.id, clean.number)).toHaveLength(0);

    const damaged = await deliveredByCarrier(request, anita, r, 2);
    expect((await divya.post(`/carrier/loads/${damaged.id}/pod`, { lrNumber: damaged.lrNumber, remarks: '2 ctn damaged' })).status()).toBe(200);
    expect(forTrip(await list(anita), damaged.id, damaged.number).some((n) => n.kind === 'POD_AUTO_ACCEPTED')).toBe(false);
  });
});
