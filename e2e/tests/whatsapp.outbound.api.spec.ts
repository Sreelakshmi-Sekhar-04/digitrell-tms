import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { awardedTrip, refs, shipperHead } from './trips.helpers';
import { freshFleet } from './lr.helpers';
import { db, removeLogin } from './driver.notify.helpers';
import { mockNext, mockRequests, mockReset } from './whatsapp.mock';

const SEND = '/api/ext/v3/messageTemplates/send';
const TEXT = '/api/ext/v3/conversations/messages/text';
const sent = async (request: APIRequestContext, path: string) => (await mockRequests(request)).filter((r) => r.method === 'POST' && r.path === path);
const outbox = (driverId: string) =>
  JSON.parse(db(`console.log(JSON.stringify(await p.whatsAppOutbox.findMany({where:{driverId:'${driverId}'},orderBy:{createdAt:'asc'}})))`)) as { kind: string; state: string; error: string | null; template: string | null; phoneMasked: string }[];
const phoneOf = (driverId: string) => db(`console.log((await p.driver.findUnique({where:{id:'${driverId}'}})).phone)`).replace(/\D/g, '');

async function awarded(request: APIRequestContext) {
  const anita = await shipperHead(request);
  return awardedTrip(request, anita, await refs(anita), { pune: true });
}
const assign = async (request: APIRequestContext, tripId: string, f: { truck: { id: string }; driver: { id: string } }) =>
  (await asUser(request, USERS.carrier)).post(`/carrier/loads/${tripId}/assign`, { truckId: f.truck.id, driverId: f.driver.id });

test.describe('WhatsApp outbound: assignment and session messages (API)', () => {
  test.beforeEach(async ({ request }) => {
    await mockReset(request);
  });

  test('assignment sends the template once', async ({ request }) => {
    const f = await freshFleet(request);
    const trip = await awarded(request);
    expect((await assign(request, trip.id, f)).status()).toBe(200);
    await expect.poll(async () => (await sent(request, SEND)).length).toBe(1);
    const body = (await sent(request, SEND))[0].body as { template_name: string; recipients: { phone_number: string; local_message_id: string; custom_params: { name: string; value: string }[] }[] };
    expect(body.template_name).toBe('trip_assigned');
    expect(body.recipients[0].phone_number).toBe(phoneOf(f.driver.id));
    expect(body.recipients[0].custom_params.map((c) => c.name)).toEqual(['trip_number', 'route', 'reporting_time', 'truck_number', 'pickup_address']);
    expect(body.recipients[0].custom_params[0].value).toBe(trip.number);
    await expect.poll(() => outbox(f.driver.id).map((o) => o.state)).toEqual(['ACCEPTED']);
    expect(outbox(f.driver.id)[0].phoneMasked).toMatch(/^\*{6}\d{4}$/);
    // Saving the same assignment again sends nothing more.
    expect((await assign(request, trip.id, f)).status()).toBe(200);
    await new Promise((r) => setTimeout(r, 700));
    expect(await sent(request, SEND)).toHaveLength(1);
  });

  test('truck change sends again', async ({ request }) => {
    const f = await freshFleet(request);
    const trip = await awarded(request);
    expect((await assign(request, trip.id, f)).status()).toBe(200);
    await expect.poll(async () => (await sent(request, SEND)).length).toBe(1);
    const g = await freshFleet(request);
    expect((await assign(request, trip.id, { truck: g.truck, driver: f.driver })).status()).toBe(200);
    await expect.poll(async () => (await sent(request, SEND)).length).toBe(2);
  });

  test('driver without login still gets it', async ({ request }) => {
    const f = await freshFleet(request);
    removeLogin(f.driver.id);
    expect(db(`console.log(String(await p.user.count({where:{driverId:'${f.driver.id}'}})))`)).toBe('0');
    expect((await assign(request, (await awarded(request)).id, f)).status()).toBe(200);
    await expect.poll(async () => (await sent(request, SEND)).length).toBe(1);
  });

  test('wati down does not block assignment', async ({ request }) => {
    const f = await freshFleet(request);
    await mockNext(request, { path: '/messageTemplates/send', status: 500, body: { error: 'down' } });
    expect((await assign(request, (await awarded(request)).id, f)).status()).toBe(200);
    await expect.poll(() => outbox(f.driver.id).map((o) => `${o.state}:${o.error}`)).toEqual(['FAILED:HTTP_500']);
    expect(await sent(request, SEND)).toHaveLength(1);
  });

  test('200 with success:false is FAILED', async ({ request }) => {
    const f = await freshFleet(request);
    await mockNext(request, { path: '/messageTemplates/send', status: 200, body: { success: false, error: 'x' } });
    expect((await assign(request, (await awarded(request)).id, f)).status()).toBe(200);
    await expect.poll(() => outbox(f.driver.id).map((o) => `${o.state}:${o.error}`)).toEqual(['FAILED:WATI_REJECTED']);
  });

  test('200 with an empty body is FAILED, not accepted', async ({ request }) => {
    const f = await freshFleet(request);
    await mockNext(request, { path: '/messageTemplates/send', status: 200 });
    expect((await assign(request, (await awarded(request)).id, f)).status()).toBe(200);
    await expect.poll(() => outbox(f.driver.id).map((o) => `${o.state}:${o.error}`)).toEqual(['FAILED:WATI_REJECTED']);
  });

  test('unassigning sends a session text when the window is open', async ({ request }) => {
    const f = await freshFleet(request);
    const trip = await awarded(request);
    expect((await assign(request, trip.id, f)).status()).toBe(200);
    db(`await p.whatsAppSession.upsert({where:{driverId:'${f.driver.id}'},create:{driverId:'${f.driver.id}',lastInboundAt:new Date()},update:{lastInboundAt:new Date()}})`);
    await mockReset(request);
    const g = await freshFleet(request);
    expect((await assign(request, trip.id, g)).status()).toBe(200);
    await expect.poll(async () => (await sent(request, TEXT)).length).toBe(1);
    const msg = (await sent(request, TEXT))[0].body as { target: string; text: string };
    expect(msg.target).toBe(phoneOf(f.driver.id));
    expect(msg.text).toBe(`You're off ${trip.number}.`);
    await expect.poll(() => outbox(f.driver.id).filter((o) => o.kind === 'TRIP_UPDATE').map((o) => o.state)).toEqual(['ACCEPTED']);
  });

  test('without a session and without an update template nothing is sent', async ({ request }) => {
    const f = await freshFleet(request);
    const trip = await awarded(request);
    expect((await assign(request, trip.id, f)).status()).toBe(200);
    await mockReset(request);
    expect((await assign(request, trip.id, await freshFleet(request))).status()).toBe(200);
    await expect.poll(() => outbox(f.driver.id).filter((o) => o.kind === 'TRIP_UPDATE').map((o) => o.state)).toEqual(['SKIPPED_NO_SESSION']);
    expect(await sent(request, TEXT)).toHaveLength(0);
    expect((await sent(request, SEND)).filter((r) => JSON.stringify(r.body).includes(phoneOf(f.driver.id)))).toHaveLength(0);
  });
});
