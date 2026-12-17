import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, apiLogin, asUser } from './helpers';
import { awardedTrip, bookMode, bookPune, refs, sourcingLane } from './trips.helpers';
import { deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';

/**
 * Carrier guided chat (POST /assistant/guide/action): a tapped option is prepared by the SAME carrier action the
 * AI uses. Nothing changes until Confirm, the action's roles are enforced on the server, and only the carrier's
 * own shipments can be reached.
 */
type Client = Awaited<ReturnType<typeof asUser>>;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const guide = (c: Client, kind: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  c.post('/assistant/guide/action', { kind, args, said: `${kind} test`, ...extra });

async function card(c: Client, kind: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const res = await guide(c, kind, args, extra);
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  expect(body.action, body.reply).toBeTruthy();
  expect(body.action).toMatchObject({ kind, status: 'PENDING' });
  return body as { conversationId: string; reply: string; action: { id: string; lines: { label: string; value: string }[] } };
}

const confirm = async (c: Client, id: string) => {
  const res = await c.post(`/assistant/actions/${id}/confirm`);
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
};
const loadOf = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load;

const offered = async (request: APIRequestContext) => {
  const anita = await asUser(request, USERS.shipperHead);
  return bookPune(anita, await refs(anita));
};

test.describe('Carrier guided chat actions (API)', () => {
  test('accept a quote request: a card first, nothing changes until Confirm; extra args are ignored', async ({ request }) => {
    const trip = await offered(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await loadOf(divya, trip.id)).panel).toBe('offer');
    // `amount` is not a parameter of the action: it is dropped, the contract rate is used.
    const c = await card(divya, 'ACCEPT_OFFER', { number: trip.number, amount: 1 });
    expect(c.action.lines.map((l) => l.label)).toContain('Contract rate');
    expect(c.action.lines.find((l) => l.label === 'Contract rate')!.value).not.toContain('₹1 ');
    expect((await loadOf(divya, trip.id)).panel).toBe('offer');
    const done = await confirm(divya, c.action.id);
    expect(done.result).toMatchObject({ tripId: trip.id, tripNumber: trip.number });
    expect((await loadOf(divya, trip.id)).panel).toBe('won');

    // The choice, the reply and the confirmed result are kept in the conversation (Past chats).
    const conv = await (await divya.get(`/assistant/conversations/${c.conversationId}`)).json();
    expect(conv.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'assistant']);
    expect(conv.messages[0].content).toBe('ACCEPT_OFFER test');
  });

  test('broadcast with a contract rate: Accept sends that rate as the quote and awards nothing', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookMode(anita, await refs(anita), 'BROADCAST');
    const vijay = await asUser(request, USERS.carrier);
    const before = await loadOf(vijay, trip.id);
    expect(before.offer).toMatchObject({ mode: 'BROADCAST', action: 'ACCEPT_OR_PASS' });
    const c = await card(vijay, 'ACCEPT_OFFER', { number: trip.number });
    expect(c.action.lines.map((l) => l.label)).toContain('After you accept');
    const done = await confirm(vijay, c.action.id);
    expect(done.result.message).toBe(`Quote sent for ${trip.number}, waiting for the shipper to award`);
    const after = await loadOf(vijay, trip.id);
    expect(after.panel).toBe('quoted');
    expect(after.offer.myQuote.amount).toBe(before.offer.contractRate);
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('QUOTES_REQUESTED');
  });

  test('broadcast without a contract rate: no accept card; the reply says to send a rate', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar] });
    try {
      const trip = (await (await lane.book('BROADCAST', { quoteWindowHours: 4 })).json()).trip;
      const res = await guide(await asUser(request, USERS.carrier), 'ACCEPT_OFFER', { number: trip.number });
      const body = await res.json();
      expect(body.action).toBeFalsy();
      expect(body.reply).toContain('needs your own rate');
    } finally {
      await lane.restore();
    }
  });

  test('assign truck and driver from master data; a driver already on a shipment is refused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await awardedTrip(request, anita, r, { pune: true });
    const f = await freshFleet(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const load = await loadOf(divya, trip.id);
    // The chat lists the load's own choices: the fresh truck and driver are there and free.
    expect(load.execution.assignment.trucks.map((t: { number: string }) => t.number)).toContain(f.truck.number);
    expect(load.execution.assignment.drivers.find((d: { name: string }) => d.name === f.driver.name).status).toBe('FREE');

    const c = await card(divya, 'ASSIGN_TRUCK', { number: trip.number, truck: f.truck.number, driver: f.driver.name });
    await confirm(divya, c.action.id);
    expect((await loadOf(divya, trip.id)).execution.driverName).toBe(f.driver.name);

    // That driver is now on a shipment: assigning them to another one is refused by the same rules, with no card.
    const second = await awardedTrip(request, anita, r, { pune: true });
    const f2 = await freshFleet(request);
    const res = await guide(divya, 'ASSIGN_TRUCK', { number: second.number, truck: f2.truck.number, driver: f.driver.name });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.action ?? null).toBeNull();
    expect(body.error).toBeTruthy();
    expect((await loadOf(divya, second.id)).panel).toBe('won');
  });

  test('status updates follow the order: Loaded before Reached pickup and delivered before Reached drop are refused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const ready = await readyTrip(request, anita, r);
    const divya = await asUser(request, USERS.carrierTraffic);

    const early = await (await guide(divya, 'ADD_TRIP_EVENT', { number: ready.number, step: 'LOADED', eta: '2031-01-01T10:00' })).json();
    expect(early.action ?? null).toBeNull();
    expect(early.error).toContain('Reached pickup');

    const pickup = await card(divya, 'ADD_TRIP_EVENT', { number: ready.number, step: 'REACHED_PICKUP' });
    await confirm(divya, pickup.action.id);
    expect((await loadOf(divya, ready.id)).execution.tracking.reachedPickup).toBe(true);
    // Recorded once only.
    const again = await (await guide(divya, 'ADD_TRIP_EVENT', { number: ready.number, step: 'REACHED_PICKUP' })).json();
    expect(again.action ?? null).toBeNull();

    const loaded = await loadedTrip(request, anita, r);
    const tooSoon = await (await guide(divya, 'MARK_DELIVERED', { number: loaded.number, goodQty: 10, damagedQty: 0 })).json();
    expect(tooSoon.action ?? null).toBeNull();
    expect(tooSoon.error).toContain('Reached drop');
  });

  test('report a problem on the road: kind and remarks prepared as a card, Confirm puts it on hold', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const c = await card(divya, 'REPORT_PROBLEM', { number: trip.number, kind: 'BREAKDOWN', description: 'Clutch failed near Solapur' });
    expect((await loadOf(divya, trip.id)).panel).toBe('transit');
    await confirm(divya, c.action.id);
    const after = await loadOf(divya, trip.id);
    expect(after.panel).toBe('hold');
    expect(after.execution.exception).toMatchObject({ kind: 'BREAKDOWN', description: 'Clutch failed near Solapur' });
  });

  test('submit the POD with a photo attached in the chat', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));
    const token = await apiLogin(request, USERS.carrierTraffic);
    const up = await request.post(`${API_URL}/assistant/attachments`, {
      headers: { Authorization: `Bearer ${token}` },
      multipart: { file: { name: 'signed-pod.png', mimeType: 'image/png', buffer: PNG } },
    });
    expect(up.status(), await up.text()).toBe(201);
    const divya = await asUser(request, USERS.carrierTraffic);
    const c = await card(divya, 'UPLOAD_POD', { number: trip.number, lrNumber: trip.lrNumber }, { attachmentIds: [(await up.json()).id] });
    expect(c.action.lines).toContainEqual({ label: 'Matches the issued LR', value: 'Yes' });
    await confirm(divya, c.action.id);
    expect((await loadOf(divya, trip.id)).execution.pod.uploaded).toBe(true);
  });

  test('roles are enforced on the server: accounts cannot answer offers or assign; only the owner approves invoices', async ({ request }) => {
    const trip = await offered(request);
    const suresh = await asUser(request, USERS.carrierAccounts);
    const divya = await asUser(request, USERS.carrierTraffic);
    const accept = await guide(suresh, 'ACCEPT_OFFER', { number: trip.number });
    expect(accept.status()).toBe(403);
    expect((await accept.json()).error.message).toMatch(/owner or traffic manager/i);
    expect((await guide(suresh, 'ASSIGN_TRUCK', { number: trip.number, truck: 'x', driver: 'y' })).status()).toBe(403);
    expect((await guide(suresh, 'REPORT_PROBLEM', { number: trip.number, kind: 'DELAY', description: 'x' })).status()).toBe(403);
    expect((await guide(divya, 'APPROVE_CARRIER_INVOICE', { number: trip.number })).status()).toBe(403);
    expect((await guide(divya, 'SEND_INVOICE', { number: trip.number })).status()).toBe(403);
    // Nothing changed.
    expect((await loadOf(divya, trip.id)).panel).toBe('offer');
  });

  test('another carrier cannot reach this carrier’s shipments; a shipper cannot use carrier actions', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const arjun = await asUser(request, USERS.otherCarrier);
    expect((await arjun.get(`/carrier/loads/${trip.id}`)).status()).toBe(404);
    const res = await guide(arjun, 'REPORT_PROBLEM', { number: trip.number, kind: 'DELAY', description: 'Traffic' });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.action ?? null).toBeNull();
    expect(body.error).toContain('No shipment');

    // A card prepared by one user cannot be confirmed by another, even in the same company.
    const divya = await asUser(request, USERS.carrierTraffic);
    const c = await card(divya, 'REPORT_PROBLEM', { number: trip.number, kind: 'DELAY', description: 'Traffic at toll' });
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/assistant/actions/${c.action.id}/confirm`)).status()).toBe(404);
    expect((await arjun.post(`/assistant/actions/${c.action.id}/confirm`)).status()).toBe(404);

    // Someone else's conversation cannot be written to, even in the same company.
    const other = await guide(vijay, 'REPORT_PROBLEM', { number: trip.number, kind: 'DELAY', description: 'Traffic' }, { conversationId: c.conversationId });
    expect(other.status()).toBe(404);

    // The shipper's assistant has no carrier actions.
    const shipper = await guide(anita, 'REPORT_PROBLEM', { number: trip.number, kind: 'DELAY', description: 'x' });
    expect(shipper.status()).toBe(400);
    expect((await guide(anita, 'CREATE_BOOKING', {})).status()).toBe(400);
  });

  test('bad requests: an unknown action kind and missing args are 400', async ({ request }) => {
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await guide(divya, 'DROP_TABLES', { number: 'SH-1' })).status()).toBe(400);
    expect((await divya.post('/assistant/guide/action', { kind: 'ACCEPT_OFFER' })).status()).toBe(400);
  });
});
