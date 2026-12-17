import { expect, test } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { otherCompanyTripNumber } from './trips.helpers';

// Phase-1 shipper chat assistant, run against the deterministic fake model (ASSISTANT_FAKE_MODEL=1).
const firstTripNumber = async (client: Awaited<ReturnType<typeof asUser>>) => {
  const { trips } = await (await client.get('/trips')).json();
  expect(trips.length).toBeGreaterThan(0);
  return trips[0].number as string;
};

test.describe('Shipper chat assistant (API)', () => {
  test('needs a login', async ({ request }) => {
    expect((await request.post(`${API_URL}/assistant/messages`, { data: { message: 'hi' } })).status()).toBe(401);
    expect((await request.get(`${API_URL}/assistant/conversations`)).status()).toBe(401);
  });

  test('a carrier user can chat: 200, no business tools used', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const res = await vijay.post('/assistant/messages', { message: 'hi' });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.conversationId).toBeTruthy();
    expect(body.toolsUsed).toEqual([]);
    expect(body.trips).toEqual([]);
    expect(body.action ?? null).toBeNull();
    expect(body.reply.length).toBeGreaterThan(0);
    expect((await vijay.get('/assistant/conversations')).status()).toBe(200);
  });

  test('a carrier user cannot see or continue shipper conversations, and a shipper cannot see theirs', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const vijay = await asUser(request, USERS.carrier);
    const shipperChat = (await (await lakshmi.post('/assistant/messages', { message: 'Any approvals waiting?' })).json()).conversationId;
    const carrierChat = (await (await vijay.post('/assistant/messages', { message: 'hello' })).json()).conversationId;

    expect((await vijay.get(`/assistant/conversations/${shipperChat}`)).status()).toBe(404);
    expect((await vijay.post('/assistant/messages', { conversationId: shipperChat, message: 'hi' })).status()).toBe(404);
    const { conversations } = await (await vijay.get('/assistant/conversations')).json();
    expect(conversations.map((c: { id: string }) => c.id)).not.toContain(shipperChat);
    expect(conversations.map((c: { id: string }) => c.id)).toContain(carrierChat);
    expect((await lakshmi.get(`/assistant/conversations/${carrierChat}`)).status()).toBe(404);
  });

  test('a trip number is looked up with get_trip and returns that trip', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const number = await firstTripNumber(lakshmi);
    const res = await lakshmi.post('/assistant/messages', { message: `What is the status of ${number}?` });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.conversationId).toBeTruthy();
    expect(body.toolsUsed).toContain('get_trip');
    expect(body.reply.startsWith(number)).toBe(true);
    expect(body.reply).toContain('Status:');
    expect(body.reply).not.toContain('{');
  });

  test('a quotes question uses list_quotes and replies in plain text', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const number = await firstTripNumber(lakshmi);
    const res = await lakshmi.post('/assistant/messages', { message: `Show the quotes for ${number}` });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.toolsUsed).toContain('list_quotes');
    expect(body.reply).toContain(number);
    expect(body.reply).not.toContain('{');
  });

  test('a trips-on-the-road question uses search_trips and replies in plain text', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const res = await lakshmi.post('/assistant/messages', { message: 'show trips on the road' });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.toolsUsed).toContain('search_trips');
    expect(body.reply).toMatch(/trips? found|No trips found/);
    expect(body.reply).not.toContain('{');
  });

  test("another company's trip number is not revealed", async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const theirs = await otherCompanyTripNumber(request);
    // Guard: the number must not be one of the demo company's own.
    const own = (await (await lakshmi.get('/trips')).json()).trips.map((t: { number: string }) => t.number);
    expect(own).not.toContain(theirs);

    const res = await lakshmi.post('/assistant/messages', { message: `Tell me about ${theirs}` });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.reply).toContain('No trip');
    expect(body.reply).not.toContain('{');
    expect(body.reply).not.toContain('"status"');
    expect(body.reply).not.toContain('Sunrise');
  });

  test('an approvals question uses list_approvals', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const res = await lakshmi.post('/assistant/messages', { message: 'Any approvals waiting for me?' });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.toolsUsed).toEqual(['list_approvals']);
    expect(body.reply).toMatch(/approvals? waiting for you|Nothing is waiting for your approval/);
    expect(body.reply).not.toContain('{');
  });

  test('a follow-up in the same conversation appends, and the list shows it', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const first = await (await lakshmi.post('/assistant/messages', { message: 'Any approvals waiting?' })).json();
    const second = await lakshmi.post('/assistant/messages', { conversationId: first.conversationId, message: 'And hello again' });
    expect(second.status()).toBe(200);
    expect((await second.json()).conversationId).toBe(first.conversationId);

    const detail = await (await lakshmi.get(`/assistant/conversations/${first.conversationId}`)).json();
    expect(detail.conversation.id).toBe(first.conversationId);
    const roles = detail.messages.map((m: { role: string }) => m.role);
    expect(roles).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(detail.messages[0].content).toBe('Any approvals waiting?');
    expect(detail.messages[2].content).toBe('And hello again');

    const { conversations } = await (await lakshmi.get('/assistant/conversations')).json();
    expect(conversations.map((c: { id: string }) => c.id)).toContain(first.conversationId);
  });

  test('another user, even in the same company, cannot read or continue the conversation', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const arjun = await asUser(request, USERS.demoExec);
    const { conversationId } = await (await lakshmi.post('/assistant/messages', { message: 'Any approvals waiting?' })).json();

    expect((await arjun.get(`/assistant/conversations/${conversationId}`)).status()).toBe(404);
    expect((await arjun.post('/assistant/messages', { conversationId, message: 'hello' })).status()).toBe(404);
    const { conversations } = await (await arjun.get('/assistant/conversations')).json();
    expect(conversations.map((c: { id: string }) => c.id)).not.toContain(conversationId);
    expect((await lakshmi.get(`/assistant/conversations/${conversationId}`)).status()).toBe(200);
  });

  test('an empty or over-long message is a 400 with a field error', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    for (const message of ['', '   ', 'x'.repeat(2001)]) {
      const res = await lakshmi.post('/assistant/messages', { message });
      expect(res.status(), `length ${message.length}`).toBe(400);
      expect((await res.json()).error.fields.message).toBeTruthy();
    }
    // Boundary: exactly the limit is accepted.
    expect((await lakshmi.post('/assistant/messages', { message: 'x'.repeat(2000) })).status()).toBe(200);
  });

  // Phase 2: the same turn as Server-Sent Events.
  const parseSse = (body: string) =>
    body
      .split('\n\n')
      .filter((b) => b.trim())
      .map((block) => {
        const event = /^event: (.+)$/m.exec(block)![1]!;
        const data = JSON.parse(/^data: (.+)$/m.exec(block)![1]!);
        return { event, data };
      });

  test('the stream sends conversation, tool, delta chunks and done with the trip link data', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const { trips } = await (await lakshmi.get('/trips')).json();
    const asked = trips[0] as { id: string; number: string };
    const res = await lakshmi.post('/assistant/messages/stream', { message: `What is the status of ${asked.number}?` });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('text/event-stream');
    const events = parseSse(await res.text());

    expect(events[0]!.event).toBe('conversation');
    expect(events[0]!.data.conversationId).toBeTruthy();
    const tools = events.filter((e) => e.event === 'tool');
    expect(tools.length).toBeGreaterThanOrEqual(1);
    expect(tools[0]!.data.name).toBe('get_trip');
    expect(tools[0]!.data.label).toBeTruthy();
    const deltas = events.filter((e) => e.event === 'delta');
    expect(deltas.length).toBeGreaterThanOrEqual(2);
    const done = events[events.length - 1]!;
    expect(done.event).toBe('done');
    expect(done.data.toolsUsed).toContain('get_trip');
<<<<<<< HEAD
    expect(done.data.trips).toContainEqual({ number: asked.number, id: asked.id, href: `/trips/${asked.id}` });
=======
    expect(done.data.trips).toContainEqual({ number: asked.number, id: asked.id, href: `/shipments/${asked.id}` }); // the screens were renamed from Trips to Shipments
    expect(done.data.trips).toContainEqual({ number: asked.number, id: asked.id, href: `/shipments/${asked.id}` });
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    expect(deltas.map((d) => d.data.text).join('')).toBe(done.data.reply);
    expect(events.some((e) => e.event === 'error')).toBe(false);

    // The streamed turn is stored like a normal one.
    const detail = await (await lakshmi.get(`/assistant/conversations/${events[0]!.data.conversationId}`)).json();
    expect(detail.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);
  });

  test("the stream does not link another company's trip", async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const theirs = await otherCompanyTripNumber(request);
    const res = await lakshmi.post('/assistant/messages/stream', { message: `Tell me about ${theirs}` });
    expect(res.status()).toBe(200);
    const events = parseSse(await res.text());
    const done = events[events.length - 1]!;
    expect(done.event).toBe('done');
    expect(done.data.trips).toEqual([]);
    expect(done.data.reply).toContain('No trip');
    expect(done.data.reply).not.toContain('Sunrise');
  });

  test('the stream endpoint refuses like /messages: 401, 400 as JSON before any event', async ({ request }) => {
    expect((await request.post(`${API_URL}/assistant/messages/stream`, { data: { message: 'hi' } })).status()).toBe(401);
    const vijay = await asUser(request, USERS.carrier);
    // A carrier user is served by the carrier assistant now (200 event stream), not refused.
    expect((await vijay.post('/assistant/messages/stream', { message: 'hi' })).status()).toBe(200);

    const lakshmi = await asUser(request, USERS.demoHead);
    for (const message of ['', '   ', 'x'.repeat(2001)]) {
      const res = await lakshmi.post('/assistant/messages/stream', { message });
      expect(res.status(), `length ${message.length}`).toBe(400);
      expect(res.headers()['content-type']).toContain('application/json');
      expect((await res.json()).error.fields.message).toBeTruthy();
    }
    const other = await lakshmi.post('/assistant/messages/stream', { conversationId: 'does-not-exist', message: 'hi' });
    expect(other.status()).toBe(404);
  });
});

// Book a truck by chat: prepare (nothing created), then Confirm or Cancel on the card.
const futureDate = (days = 7) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const bookMessage = (extra: Record<string, string> = {}) =>
  'book: ' +
  Object.entries({
    pickup: 'Sriperumbudur Plant',
    drop: 'Kompally DC',
    pickupDate: futureDate(),
    truckType: '32ft SXL',
    material: 'Packed rice bags',
    weightTonnes: '14',
<<<<<<< HEAD
=======
    ...extra, // packages, carrier search and truck are suggested by the server when not given
    packageQty: '40',
    packageUnit: 'Bags',
    weight: '14',
    weightUnit: 'tonnes',
    reportingAt: `${futureDate()}T09:00`,
    sourcingMode: 'Contract',
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    ...extra,
  })
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

type Client = Awaited<ReturnType<typeof asUser>>;
const prepare = async (client: Client, extra: Record<string, string> = {}, conversationId?: string) => {
  const res = await client.post('/assistant/messages', { message: bookMessage(extra), ...(conversationId ? { conversationId } : {}) });
  expect(res.status()).toBe(200);
  return (await res.json()) as { conversationId: string; reply: string; toolsUsed: string[]; action?: any };
};

test.describe('Shipper chat assistant: book a truck (API)', () => {
  test('prepare returns a PENDING action with summary lines and creates no trip', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const before = (await (await lakshmi.get('/trips')).json()).trips.length;
    const body = await prepare(lakshmi);
    expect(body.toolsUsed).toContain('prepare_booking');
    expect(body.action).toMatchObject({ kind: 'CREATE_BOOKING', status: 'PENDING' });
    expect(body.action.id).toBeTruthy();
    expect(body.action.title).toBeTruthy();
    expect(new Date(body.action.expiresAt).getTime()).toBeGreaterThan(Date.now());
    const lines = Object.fromEntries(body.action.lines.map((l: { label: string; value: string }) => [l.label, l.value]));
    expect(lines['Pickup']).toContain('Sriperumbudur Plant');
    expect(lines['Drop']).toContain('Kompally DC');
    expect(lines['Truck']).toBe('32ft SXL');
    expect(lines['Weight']).toBe('14 t');
    expect(lines['Material']).toBe('Packed rice bags');
<<<<<<< HEAD
=======
    expect(lines['Packages']).toMatch(/\(suggested\)/); // never asked: suggested from the material
    // 14 t is above the recorded 7-9 t of a 32ft SXL: the new "Check truck" warning, the card is still there to confirm.
    expect(lines['Check truck']).toMatch(/below 14 T/);
    expect(lines['Material']).toBe('Packed rice bags (40 Bags)');
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    expect((await (await lakshmi.get('/trips')).json()).trips.length).toBe(before);
    await lakshmi.post(`/assistant/actions/${body.action.id}/cancel`);
  });

  test('confirm books the trip: 200 CONFIRMED with tripId and number, and the trip is listed', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const { action } = await prepare(lakshmi);
    const res = await lakshmi.post(`/assistant/actions/${action.id}/confirm`);
    expect(res.status()).toBe(200);
    const done = await res.json();
    expect(done.status).toBe('CONFIRMED');
    expect(done.result.tripId).toBeTruthy();
    expect(done.result.tripNumber).toMatch(/^[A-Z]{2,3}-\d+$/);
    const { trips } = await (await lakshmi.get('/trips')).json();
    const trip = trips.find((t: { number: string }) => t.number === done.result.tripNumber);
    expect(trip).toBeTruthy();
    expect(trip.id).toBe(done.result.tripId);
  });

  test('a second confirm is a 409 ACTION_ALREADY_DONE and books only one trip', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const { action } = await prepare(lakshmi);
    const first = await lakshmi.post(`/assistant/actions/${action.id}/confirm`);
    expect(first.status()).toBe(200);
    const again = await lakshmi.post(`/assistant/actions/${action.id}/confirm`);
    expect(again.status()).toBe(409);
    expect(JSON.stringify(await again.json())).toContain('ACTION_ALREADY_DONE');
    const number = (await first.json()).result.tripNumber;
    const { trips } = await (await lakshmi.get('/trips')).json();
    expect(trips.filter((t: { number: string }) => t.number === number)).toHaveLength(1);
  });

  test('cancel gives CANCELLED, books nothing, and the action can no longer be confirmed', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const before = (await (await lakshmi.get('/trips')).json()).trips.length;
    const { action } = await prepare(lakshmi);
    const res = await lakshmi.post(`/assistant/actions/${action.id}/cancel`);
    expect(res.status()).toBe(200);
    expect((await res.json()).status).toBe('CANCELLED');
    expect((await lakshmi.post(`/assistant/actions/${action.id}/confirm`)).status()).toBe(409);
    expect((await lakshmi.post(`/assistant/actions/${action.id}/cancel`)).status()).toBe(409);
    expect((await (await lakshmi.get('/trips')).json()).trips.length).toBe(before);
  });

  test('cancel after confirm is a 409 and the booking stays', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const { action } = await prepare(lakshmi);
    const done = await (await lakshmi.post(`/assistant/actions/${action.id}/confirm`)).json();
    const res = await lakshmi.post(`/assistant/actions/${action.id}/cancel`);
    expect(res.status()).toBe(409);
    expect(JSON.stringify(await res.json())).toContain('ACTION_ALREADY_DONE');
    const { trips } = await (await lakshmi.get('/trips')).json();
    expect(trips.map((t: { number: string }) => t.number)).toContain(done.result.tripNumber);
  });

  test('another user in the same company, and another company, get 404 and the action stays PENDING', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const { action, conversationId } = await prepare(lakshmi);
    for (const who of [USERS.demoExec, USERS.otherShipper]) {
      const other = await asUser(request, who);
      expect((await other.post(`/assistant/actions/${action.id}/confirm`)).status(), who.email).toBe(404);
      expect((await other.post(`/assistant/actions/${action.id}/cancel`)).status(), who.email).toBe(404);
    }
    const detail = await (await lakshmi.get(`/assistant/conversations/${conversationId}`)).json();
    expect(detail.messages.find((m: { action?: unknown }) => m.action).action.status).toBe('PENDING');
    await lakshmi.post(`/assistant/actions/${action.id}/cancel`);
  });

  test('an unknown action id is a 404, for shipper and carrier users alike', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    expect((await lakshmi.post('/assistant/actions/does-not-exist/confirm')).status()).toBe(404);
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post('/assistant/actions/does-not-exist/confirm')).status()).toBe(404);
  });

  const invalid: [string, Record<string, string>, RegExp][] = [
    ['an unknown pickup address', { pickup: 'Nowhere Depot' }, /Nowhere Depot|not a saved|pickup/i],
    ['an unknown drop address', { drop: 'Atlantis Hub' }, /Atlantis Hub|not a saved|drop/i],
    ['a pickup date in the past', { pickupDate: '2020-01-01' }, /date|past|today/i],
    ['a malformed pickup date', { pickupDate: 'next friday' }, /date/i],
    ['a zero weight', { weight: '0' }, /weight/i],
  ];
  for (const [name, extra, expected] of invalid) {
    test(`${name}: no action is created and the reply explains`, async ({ request }) => {
      const lakshmi = await asUser(request, USERS.demoHead);
      const body = await prepare(lakshmi, extra);
      expect(body.toolsUsed).toContain('prepare_booking');
      expect(body.action ?? null).toBeNull();
      expect(body.reply).toMatch(expected);
      expect(body.reply).not.toContain('{');
    });
  }

  test('a truck type with no contract rate on the lane does not create a bookable action', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    // The lane's contract rates are for 32ft SXL; a 14ft truck has none.
    const body = await prepare(lakshmi, { truckType: '14ft' });
    expect(body.action ?? null).toBeNull();
    expect(body.reply).toMatch(/rate|carrier|truck/i);
  });

  test('GET conversation shows the action with its current status and result', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const { action, conversationId } = await prepare(lakshmi);
    const find = async () =>
      (await (await lakshmi.get(`/assistant/conversations/${conversationId}`)).json()).messages.find(
        (m: { action?: unknown }) => m.action,
      ).action;
    expect(await find()).toMatchObject({ id: action.id, status: 'PENDING' });
    const done = await (await lakshmi.post(`/assistant/actions/${action.id}/confirm`)).json();
    const after = await find();
    expect(after.status).toBe('CONFIRMED');
    expect(after.result).toEqual(done.result);
    expect(after.lines.length).toBe(action.lines.length);
  });

  test('a second prepare in the same conversation cancels the first', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const first = await prepare(lakshmi);
    const second = await prepare(lakshmi, { material: 'Cooking oil' }, first.conversationId);
    expect(second.action.id).not.toBe(first.action.id);
    expect(second.action.status).toBe('PENDING');
    expect((await lakshmi.post(`/assistant/actions/${first.action.id}/confirm`)).status()).toBe(409);
    const detail = await (await lakshmi.get(`/assistant/conversations/${first.conversationId}`)).json();
    const byId = Object.fromEntries(
      detail.messages.filter((m: { action?: unknown }) => m.action).map((m: any) => [m.action.id, m.action.status]),
    );
    expect(byId[first.action.id]).toBe('CANCELLED');
    expect(byId[second.action.id]).toBe('PENDING');
    await lakshmi.post(`/assistant/actions/${second.action.id}/cancel`);
  });

  test('the stream carries the action event and the same action in done', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const res = await lakshmi.post('/assistant/messages/stream', { message: bookMessage() });
    expect(res.status()).toBe(200);
    const events = parseSseBody(await res.text());
    const done = events[events.length - 1]!;
    expect(done.event).toBe('done');
    expect(done.data.action).toMatchObject({ kind: 'CREATE_BOOKING', status: 'PENDING' });
    const evt = events.find((e) => e.event === 'action');
    if (evt) expect(evt.data.id ?? evt.data.action?.id).toBe(done.data.action.id);
    await lakshmi.post(`/assistant/actions/${done.data.action.id}/cancel`);
  });
});

function parseSseBody(body: string) {
  return body
    .split('\n\n')
    .filter((b) => b.trim())
    .map((block) => ({
      event: /^event: (.+)$/m.exec(block)![1]!,
      data: JSON.parse(/^data: (.+)$/m.exec(block)![1]!),
    }));
}
