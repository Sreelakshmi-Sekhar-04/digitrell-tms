import type { APIRequestContext } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, bookPune, carrierAccepts, refs, shipperHead } from './trips.helpers';
import { BOOKED, deliveryCode, freshFleet } from './lr.helpers';
import { db } from './driver.notify.helpers';

/** Why no truck can be assigned, said in the carrier chat (and never to the shipper). */

type Fleet = Awaited<ReturnType<typeof freshFleet>>;
let parked: { trucks: string[]; drivers: string[] } = { trucks: [], drivers: [] };

/** A fresh truck and driver that are the carrier's only active ones until the test ends. */
async function onlyFleet(request: APIRequestContext): Promise<Fleet> {
  const f = await freshFleet(request);
  parked = JSON.parse(
    db(
      `const c=(await p.truck.findUnique({where:{id:'${f.truck.id}'}})).carrierId;` +
        `const w=(id)=>({where:{carrierId:c,isActive:true,id:{not:id}},select:{id:true}});` +
        `const t=(await p.truck.findMany(w('${f.truck.id}'))).map(x=>x.id),d=(await p.driver.findMany(w('${f.driver.id}'))).map(x=>x.id);` +
        `await p.truck.updateMany({where:{id:{in:t}},data:{isActive:false}});await p.driver.updateMany({where:{id:{in:d}},data:{isActive:false}});` +
        `console.log(JSON.stringify({trucks:t,drivers:d}))`,
    ),
  );
  return f;
}

test.afterEach(() => {
  const ids = (x: string[]) => x.map((i) => `'${i}'`).join(',');
  db(`await p.truck.updateMany({where:{id:{in:[${ids(parked.trucks)}]}},data:{isActive:true}});await p.driver.updateMany({where:{id:{in:[${ids(parked.drivers)}]}},data:{isActive:true}})`);
  parked = { trucks: [], drivers: [] };
});

/** A trip awarded to the carrier with the fleet assigned to it. */
async function assigned(request: APIRequestContext, f: Fleet) {
  const anita = await shipperHead(request);
  const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
  const vijay = await asUser(request, USERS.carrier);
  const res = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id });
  expect(res.status(), await res.text()).toBe(200);
  return trip;
}

const noSuggestion = async (request: APIRequestContext, id: string) =>
  (await (await (await asUser(request, USERS.carrier)).get(`/carrier/loads/${id}`)).json()).load.execution.assignment.noSuggestion as {
    message: string;
    trips: { number: string }[];
  };

test.describe('Carrier: why no truck and driver can be assigned', () => {
  test('held by an undelivered trip: said in the offer and after Accept, links to that trip, assigns once delivered', async ({ page, request }) => {
    const f = await onlyFleet(request);
    const first = await assigned(request, f);
    const vijay = await asUser(request, USERS.carrier);
    const base = `/carrier/loads/${first.id}`;
    const ok = async (p: ReturnType<typeof vijay.post>) => {
      const res = await p;
      expect(res.status(), await res.text()).toBeLessThan(300);
      return res;
    };
    await ok(vijay.post(`${base}/lr`, {}));
    await ok(vijay.post(`${base}/events`, { type: 'REACHED_PICKUP' }));
    await ok(vijay.post(`${base}/events`, { type: 'LOADED', eta: new Date(Date.now() + 30 * 3600_000).toISOString() }));
    const { exceptionId } = await (await ok(vijay.post(`${base}/exceptions`, { kind: 'BREAKDOWN', description: 'Clutch failure' }))).json();

    await vijay.post('/notifications/read-all');
    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    const anita = await shipperHead(request);
    const next = await bookPune(anita, await refs(anita), { weightTonnes: 5 });
    await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 45_000 });
    await page.getByTestId('assistant-open').click();

    const fact = `${f.truck.number} and ${f.driver.name} are still on ${first.number}, which is not delivered yet.`;
    const replies = page.locator('[data-testid="assistant-message"][data-role="assistant"]');
    const offer = replies.filter({ hasText: `New load ${next.number}` });
    await expect(offer).toContainText(fact);
    await offer.getByTestId('assistant-chip').filter({ hasText: 'Accept' }).click(); // one tap, not blocked
    const said = replies.filter({ hasText: `No truck to assign to ${next.number} yet.` });
    await expect(said).toContainText(`Accepted ${next.number}`);
    await expect(said).toContainText(`${fact} Finish that trip, then assign them here.`);
    await expect(said.getByTestId('assistant-chip').filter({ hasText: 'View fleet availability' })).toHaveCount(1);
    await said.getByTestId('assistant-chip').filter({ hasText: `Open ${first.number}` }).click();
    await expect(replies.last().getByTestId('assistant-guide-detail')).toContainText(first.number);

    // The shipper sees none of it.
    const seen = await (await anita.get(`/trips/${next.id}`)).text();
    expect(seen).not.toContain(first.number);
    expect(seen).not.toContain(f.driver.name);
    expect(seen).not.toContain('noSuggestion');

    await ok(vijay.post(`/carrier/exceptions/${exceptionId}/proposal`, { fix: 'REPAIR', label: 'Roadside repair', payer: 'CARRIER' }));
    await ok(vijay.post(`/carrier/exceptions/${exceptionId}/resolve`, {}));
    await ok(vijay.post(`${base}/events`, { type: 'REACHED_DROP' }));
    await ok(vijay.post(`${base}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp: await deliveryCode(request, first.id) }));
    await ok(vijay.post(`/carrier/loads/${next.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id }));
  });

  test('dates that overlap, then leave, are named as the cause', async ({ request }) => {
    const f = await onlyFleet(request);
    const first = await assigned(request, f);
    const anita = await shipperHead(request);
    const next = await bookPune(anita, await refs(anita));
    expect((await carrierAccepts(request, next.number, next.offeredTo.id)).status()).toBe(200);

    const dates = await noSuggestion(request, next.id);
    expect(dates.message).toContain(`${f.truck.number} is already on ${first.number} until `);
    expect(dates.message).toContain(`${f.driver.name} is already on ${first.number} until `);
    expect(dates.trips).toEqual([]);

    // Only the driver is away: the truck is freed, the driver takes leave over the pickup day.
    db(`await p.trip.update({where:{id:'${first.id}'},data:{status:'CANCELLED'}})`);
    const pickup = db(`const t=await p.trip.findUnique({where:{id:'${next.id}'}});console.log((t.pickupDate??t.reportingAt).toISOString().slice(0,10))`);
    const divya = await asUser(request, USERS.carrierTraffic);
    const leave = await divya.post(`/carrier/fleet/drivers/${f.driver.id}/leave`, { from: pickup, to: pickup, reason: 'Family' });
    expect(leave.status(), await leave.text()).toBe(201);
    expect((await noSuggestion(request, next.id)).message).toContain(`${f.driver.name} is on leave `);
  });
});
