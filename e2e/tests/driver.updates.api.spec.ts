import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { refs, shipperHead } from './trips.helpers';
import { assignedTrip, deliveryCode, freshFleet } from './lr.helpers';
import { db, joinApp } from './driver.notify.helpers';

type N = { id: string; kind: string; tripId: string | null; title: string; body: string | null };
const eta = (days: number) => new Date(Date.now() + days * 86400_000).toISOString();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const MONEY = /₹|3,?000|freight|cost|invoice|claim|budget|amount|pa(y|id|ys|yer)\b|approv|reject|too expensive/i;

/** An assigned trip with an LR and its driver signed in to the app; `fresh()` gives the notices since the last call. */
async function setup(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await assignedTrip(request, anita, await refs(anita));
  const vijay = await asUser(request, USERS.carrier);
  const lr = await vijay.post(`/carrier/loads/${trip.id}/lr`, {});
  expect(lr.status(), await lr.text()).toBe(200);
  const token = await joinApp(request, trip.driver.id);
  const headers = { Authorization: `Bearer ${token}` };
  const seen = new Set<string>();
  const all: N[] = [];
  const fresh = async () => {
    const list = (await (await request.get(`${API_URL}/notifications`, { headers })).json()).notifications as N[];
    const out = list.filter((n) => !seen.has(n.id));
    out.forEach((n) => seen.add(n.id));
    all.push(...out);
    return out.map((n) => n.kind);
  };
  await fresh();
  const driver = {
    get: (p: string) => request.get(`${API_URL}${p}`, { headers }),
    post: (p: string, data?: unknown) => request.post(`${API_URL}${p}`, { headers, data }),
    multipart: (p: string, multipart: Record<string, unknown>) => request.post(`${API_URL}${p}`, { headers, multipart: multipart as never }),
  };
  const ok = async (res: Promise<{ status(): number; text(): Promise<string> }>) => {
    const r = await res;
    expect(r.status(), await r.text()).toBeLessThan(300);
  };
  return { anita, vijay, trip, lrNumber: (await lr.json()).lrNumber as string, fresh, all, driver, ok };
}

test.describe('Carrier updates reach the driver (API)', () => {
  test('one notice for each carrier update, none for a location alone, no money anywhere', async ({ request }) => {
    const { anita, vijay, trip, lrNumber, fresh, all, ok } = await setup(request);
    const base = `/carrier/loads/${trip.id}`;
    await ok(vijay.post(`${base}/events`, { type: 'REACHED_PICKUP' }));
    expect(await fresh()).toEqual(['REACHED_PICKUP']);
    await ok(vijay.post(`${base}/events`, { type: 'LOADED', eta: eta(2) }));
    expect(await fresh()).toEqual(['IN_TRANSIT']);
    await ok(vijay.post(`${base}/events`, { type: 'LOCATION', location: 'Solapur' }));
    expect(await fresh()).toEqual([]);
    await ok(vijay.post(`${base}/events`, { type: 'LOCATION', location: 'Kurnool', eta: eta(1.5) }));
    expect(await fresh()).toEqual(['ETA_UPDATED']);

    const rep = await vijay.post(`${base}/exceptions`, { kind: 'BREAKDOWN', description: 'Clutch failure near Kurnool' });
    const { exceptionId } = await rep.json();
    expect(await fresh()).toEqual(['TRIP_ON_HOLD']);
    await ok(vijay.post(`/carrier/exceptions/${exceptionId}/proposal`, { fix: 'TRANSHIP', label: 'Tranship the goods', extraCost: 3000, payer: 'SHIPPER' }));
    expect(await fresh()).toEqual(['FIX_PROPOSED']);
    await ok(anita.post(`/trips/${trip.id}/exception/approve`));
    expect(await fresh()).toEqual(['FIX_APPROVED']);
    await ok(vijay.post(`/carrier/exceptions/${exceptionId}/resolve`, {}));
    expect(await fresh()).toEqual(['TRIP_RESUMED']);

    await ok(vijay.post(`${base}/events`, { type: 'REACHED_DROP' }));
    expect(await fresh()).toEqual(['REACHED_DROP']);
    await ok(vijay.post(`${base}/delivered`, { goodQty: 10, damagedQty: 0, otp: await deliveryCode(request, trip.id) }));
    expect(await fresh()).toEqual(['DELIVERED']);
    await ok(vijay.post(`${base}/pod`, { lrNumber }));
    expect(await fresh()).toEqual(['POD_UPLOADED']);

    for (const n of all) expect(`${n.title} ${n.body ?? ''}`, n.kind).not.toMatch(MONEY);
  });

  test('a rejected fix reads neutral: no cost, payer or shipper note', async ({ request }) => {
    const { anita, vijay, trip, fresh, all, ok } = await setup(request);
    const base = `/carrier/loads/${trip.id}`;
    await ok(vijay.post(`${base}/events`, { type: 'REACHED_PICKUP' }));
    await ok(vijay.post(`${base}/events`, { type: 'LOADED', eta: eta(2) }));
    const { exceptionId } = await (await vijay.post(`${base}/exceptions`, { kind: 'BREAKDOWN', description: 'Axle broken' })).json();
    await ok(vijay.post(`/carrier/exceptions/${exceptionId}/proposal`, { fix: 'TRANSHIP', label: 'Tranship the goods', extraCost: 3000, payer: 'SHIPPER' }));
    await fresh();
    await ok(anita.post(`/trips/${trip.id}/exception/reject`, { reason: 'Too expensive for us' }));
    expect(await fresh()).toEqual(['FIX_REJECTED']);
    expect(all[all.length - 1]!.title).toContain('the plan is changing');
    for (const n of all) expect(`${n.title} ${n.body ?? ''}`, n.kind).not.toMatch(MONEY);
  });

  test('the driver’s own updates give the driver no notice', async ({ request }) => {
    const { trip, fresh, driver, ok } = await setup(request);
    const base = `/driver/trips/${trip.id}`;
    await ok(driver.post(`${base}/events`, { type: 'REACHED_PICKUP' }));
    await ok(driver.post(`${base}/events`, { type: 'LOADED', eta: eta(1) }));
    await ok(driver.post(`${base}/problem`, { kind: 'DELAY', description: 'Traffic near Solapur' }));
    await ok(driver.post(`${base}/events`, { type: 'REACHED_DROP' }));
    await ok(driver.post(`${base}/delivered`, { goodQty: 10, damagedQty: 0, otp: await deliveryCode(request, trip.id) }));
    await ok(driver.multipart(`${base}/pod`, { photo: { name: 'pod.png', mimeType: 'image/png', buffer: PNG } }));
    expect(await fresh()).toEqual([]);
  });

  test('a driver who joined earlier gets a missing trip notice once, however many requests run at once', async ({ request }) => {
    const { trip, fresh, driver } = await setup(request);
    db(`await p.notification.deleteMany({where:{tripId:'${trip.id}',kind:'DRIVER_ASSIGNED'}})`);
    await Promise.all(Array.from({ length: 6 }, () => driver.get('/driver/trips')));
    expect(await fresh()).toEqual(['DRIVER_ASSIGNED']);
    await driver.get('/driver/trips');
    expect(await fresh()).toEqual([]);
    // Not another driver's trip, and nothing for a driver with no open trip.
    const other = await freshFleet(request);
    const token = await joinApp(request, other.driver.id);
    const headers = { Authorization: `Bearer ${token}` };
    await request.get(`${API_URL}/driver/trips`, { headers });
    expect((await (await request.get(`${API_URL}/notifications`, { headers })).json()).notifications).toEqual([]);
  });
});
