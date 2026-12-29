import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { BOOKED, assignedTrip, deliveryCode } from './lr.helpers';
import { joinApp } from './driver.notify.helpers';
import { refs, shipperHead } from './trips.helpers';

/** Wrong delivery codes: answered at once, counted once each, and never more than the 5 allowed, even in parallel. */

async function atDrop(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await assignedTrip(request, anita, await refs(anita));
  const vijay = await asUser(request, USERS.carrier);
  expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(200);
  const token = await joinApp(request, trip.driver.id);
  const driverPost = (path: string, data: object) =>
    request.post(`${API_URL}/driver/trips/${trip.id}/${path}`, { data, headers: { Authorization: `Bearer ${token}` } });
  for (const type of ['REACHED_PICKUP', 'LOADED', 'REACHED_DROP']) expect((await driverPost('events', { type })).status(), type).toBe(200);
  const otp = await deliveryCode(request, trip.id);
  const wrong = otp === '000000' ? '111111' : '000000';
  const triesLeft = async () => (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.execution.deliveryCode.triesLeft as number;
  const body = (code: string) => ({ goodQty: BOOKED, damagedQty: 0, otp: code });
  const paths = {
    driver: (code: string) => driverPost('delivered', body(code)),
    carrier: (code: string) => vijay.post(`/carrier/loads/${trip.id}/delivered`, body(code)),
  };
  return { otp, wrong, triesLeft, paths };
}

for (const path of ['driver', 'carrier'] as const) {
  test(`${path}: a wrong code answers quickly and counts once; the right code still delivers`, async ({ request }) => {
    const t = await atDrop(request);
    const started = Date.now();
    const bad = await t.paths[path](t.wrong);
    const took = Date.now() - started;
    console.log(`${path} wrong code answered ${bad.status()} in ${took} ms`);
    expect(bad.status(), await bad.text()).toBe(400);
    expect((await bad.json()).error.fields.otp).toBe('Wrong code. 4 tries left.');
    expect(took).toBeLessThan(2000);
    expect(await t.triesLeft()).toBe(4);
    const good = await t.paths[path](t.otp);
    expect(good.status(), await good.text()).toBe(200);
    expect(await t.triesLeft()).toBe(4);
  });

  test(`${path}: parallel wrong tries never pass the limit`, async ({ request }) => {
    const t = await atDrop(request);
    const all = await Promise.all(Array.from({ length: 12 }, () => t.paths[path](t.wrong)));
    const statuses = all.map((r) => r.status());
    console.log(`${path} parallel: ${statuses.join(' ')}`);
    expect(statuses.filter((s) => s === 400)).toHaveLength(5);
    expect(statuses.filter((s) => s === 409)).toHaveLength(7);
    expect(await t.triesLeft()).toBe(0);
    const late = await t.paths[path](t.otp);
    expect((await late.json()).error.code).toBe('DELIVERY_CODE_LOCKED');
  });
}
