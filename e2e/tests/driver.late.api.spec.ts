import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { assignedTrip } from './lr.helpers';
import { joinApp } from './driver.notify.helpers';
import { refs, shipperHead } from './trips.helpers';

/** A driver's new arrival time: one request, saved together, told to both sides; the shipper's time never changes. */

async function onRoad(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await assignedTrip(request, anita, await refs(anita));
  const vijay = await asUser(request, USERS.carrier);
  expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(200);
  const token = await joinApp(request, trip.driver.id);
  const post = (path: string, data: object) =>
    request.post(`${API_URL}/driver/trips/${trip.id}/${path}`, { data, headers: { Authorization: `Bearer ${token}` } });
  for (const type of ['REACHED_PICKUP', 'LOADED']) expect((await post('events', { type })).status(), type).toBe(200);
  const load = async () => (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
  const told = async (c: typeof vijay) =>
    ((await (await c.get('/notifications')).json()).notifications as { tripId: string; title: string }[]).filter((n) => n.tripId === trip.id).map((n) => n.title);
  const before = (await load()).expectedDeliveryAt as string;
  const late = new Date(Date.parse(before) + 26 * 3600_000).toISOString();
  return { post, load, told, anita, vijay, before, late };
}

test('running late is one request: eta, reason and report; both sides are told; no location needed', async ({ request }) => {
  const t = await onRoad(request);
  const body = { kind: 'DELAY', description: 'Heavy traffic', eta: t.late };
  const refused = await t.post('problem', body);
  expect(refused.status()).toBe(422);
  expect((await refused.json()).error.code).toBe('REASON_REQUIRED');
  // Refused as a whole: nothing was saved, also when the reason itself is bad.
  expect((await t.post('problem', { ...body, reason: { category: 'NOPE' } })).status()).toBe(400);
  expect((await t.load()).execution.eta).toBeNull();
  expect((await t.load()).execution.exception).toBeNull();

  expect((await t.post('problem', { ...body, reason: { category: 'TRAFFIC' } })).status()).toBe(201);
  const now = await t.load();
  expect(now.execution.eta).toBe(t.late);
  expect(now.expectedDeliveryAt).toBe(t.before);
  expect(now.panel).toBe('transit');
  expect((await t.told(t.vijay)).some((x) => /delay reported, new ETA/.test(x))).toBe(true);
  expect((await t.told(t.anita)).some((x) => /delayed: new ETA/.test(x))).toBe(true);
});

test('a new arrival time is only taken with a delay report', async ({ request }) => {
  const t = await onRoad(request);
  expect((await t.post('problem', { kind: 'BREAKDOWN', description: 'Tyre', eta: t.late })).status()).toBe(400);
});

test('a plain location tells no one; a changed arrival time tells the carrier and the shipper', async ({ request }) => {
  const t = await onRoad(request);
  const counts = async () => [(await t.told(t.vijay)).length, (await t.told(t.anita)).length];
  const start = await counts();
  expect((await t.post('events', { type: 'LOCATION', location: 'Solapur' })).status()).toBe(200);
  expect(await counts()).toEqual(start);
  const early = new Date(Date.parse(t.before) - 3600_000).toISOString();
  expect((await t.post('events', { type: 'LOCATION', location: 'Solapur', eta: early })).status()).toBe(200);
  const moved = await counts();
  expect(moved).toEqual([start[0]! + 1, start[1]! + 1]);
  // The same time again is not news.
  expect((await t.post('events', { type: 'LOCATION', location: 'Umarga', eta: early })).status()).toBe(200);
  expect(await counts()).toEqual(moved);
});
