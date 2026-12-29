import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { awardedTrip, bookPune, carrierPasses, expireQuotes, refs, setPolicy, shipperHead, sourcingLane } from './trips.helpers';

/** A message typed in a shipment's chat (tripId): who may, where it is stored, and what the assistant is told. */
type Client = Awaited<ReturnType<typeof asUser>>;
type Msg = { role: string; content: string; tripId: string | null; general?: boolean; trip?: { status: string }; action?: { id: string; status: string } };

async function say(client: Client, message: string, more: { tripId?: string; conversationId?: string; general?: boolean } = {}) {
  const res = await client.post('/assistant/messages', { message, ...more });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
}
const stored = async (client: Client, id: string) => (await (await client.get(`/assistant/conversations/${id}`)).json()).messages as Msg[];
const chats = async (client: Client) => ((await (await client.get('/assistant/conversations')).json()).conversations as unknown[]).length;

async function setup(request: APIRequestContext) {
  const anita = await shipperHead(request);
  await setPolicy(anita);
  const r = await refs(anita);
  const first = await awardedTrip(request, anita, r, { pune: true });
  const second = await awardedTrip(request, anita, r, { pune: true });
  return { anita, r, first, second };
}

test.describe('Assistant chat of one shipment (API)', () => {
  test('the question and the reply belong to the shipment, and "it" means it', async ({ request }) => {
    const { anita, first, second } = await setup(request);
    const general = await say(anita, 'which shipment is this?');
    expect(general.reply).toBe('This chat is not about one shipment.');
    expect(general.tripId ?? null).toBeNull();
    const conversationId = general.conversationId as string;

    const one = await say(anita, 'which shipment is this?', { conversationId, tripId: first.id });
    expect(one.reply).toBe(`This is the chat of ${first.number}.`);
    expect(one.tripId).toBe(first.id);
    expect(one.trip.number).toBe(first.number);

    const where = await say(anita, 'where is it?', { conversationId, tripId: second.id });
    expect(where.reply).toContain(second.number);
    expect(where.reply).not.toContain(first.number);
    expect(where.tripId).toBe(second.id);

    const rows = await stored(anita, conversationId);
    expect(rows.map((m) => m.tripId)).toEqual([null, null, first.id, first.id, second.id, second.id]);
  });

  test('looking up another shipment stays in the chat it was asked in', async ({ request }) => {
    const { anita, first, second } = await setup(request);
    const out = await say(anita, second.number, { tripId: first.id });
    expect(out.tripId).toBe(first.id);
    expect(out.reply).toContain(second.number);
    expect((await stored(anita, out.conversationId)).every((m) => m.tripId === first.id)).toBe(true);
  });

  test('a card for another shipment names it, stays in this chat after Confirm, and the result goes to that shipment', async ({ request }) => {
    const { anita, r, first } = await setup(request);
    const open = await bookPune(anita, r);
    const out = await say(anita, `cancel: trip=${open.number}; reason=NO_SUITABLE_QUOTE`, { tripId: first.id });
    expect(out.action?.status, JSON.stringify(out)).toBe('PENDING');
    expect(out.action.lines[0].value).toBe(`This is for ${open.number}, not ${first.number}.`);
    expect(out.tripId).toBe(first.id);
    const done = await anita.post(`/assistant/actions/${out.action.id}/confirm`, {});
    expect(done.status(), await done.text()).toBe(200);
    const rows = await stored(anita, out.conversationId);
    expect(rows.slice(0, 2).map((m) => m.tripId)).toEqual([first.id, first.id]);
    expect(rows[rows.length - 1]!.tripId).toBe(open.id);
  });

  test('a shipment this company may not see gets the trip API not-found answer and nothing is stored', async ({ request }) => {
    const { anita, first } = await setup(request);
    const meera = await asUser(request, USERS.otherShipper);
    const arjun = await asUser(request, USERS.otherCarrier);
    for (const [client, path] of [[meera, `/trips/${first.id}`], [arjun, `/carrier/loads/${first.id}`]] as const) {
      const before = await chats(client);
      const api = await client.get(path);
      expect(api.status()).toBe(404);
      const want = (await api.json()).error.message as string;
      for (const tripId of [first.id, 'no-such-shipment']) {
        for (const url of ['/assistant/messages', '/assistant/messages/stream']) {
          const res = await client.post(url, { message: 'where is it?', tripId });
          expect(res.status(), await res.text()).toBe(404);
          expect((await res.json()).error.message).toBe(want);
        }
      }
      expect(await chats(client)).toBe(before);
    }
    // A button tapped in that chat is refused the same way.
    const tap = await arjun.post('/assistant/guide/action', { kind: 'ASSIGN_TRUCK', args: {}, said: 'Assign truck', tripId: first.id });
    expect(tap.status(), await tap.text()).toBe(404);
    expect((await anita.post('/assistant/messages', { message: 'hi', tripId: 'x'.repeat(61) })).status()).toBe(400);
  });

  test('a carrier can use the chat of a load offered to it; a button tapped there stays there', async ({ request }) => {
    const { anita, r, first } = await setup(request);
    const offered = await bookPune(anita, r);
    const vijay = await asUser(request, USERS.carrier);
    const out = await say(vijay, 'which shipment is this?', { tripId: offered.id });
    expect(out.reply).toBe(`This is the chat of ${offered.number}.`);
    expect(out.trip.number).toBe(offered.number);
    expect((await stored(vijay, out.conversationId)).map((m) => m.tripId)).toEqual([offered.id, offered.id]);

    const tap = await vijay.post('/assistant/guide/action', { kind: 'ACCEPT_OFFER', args: { number: offered.number }, said: 'Accept', conversationId: out.conversationId, tripId: first.id });
    expect(tap.status(), await tap.text()).toBe(200);
    expect((await stored(vijay, out.conversationId)).slice(2).map((m) => m.tripId)).toEqual([first.id, first.id]);
  });
});

/** Cards that wait: one per chat, and each is checked again at Confirm. */
const cancelCard = (number: string) => `cancel: trip=${number}; reason=NO_SUITABLE_QUOTE`;
const statusOf = async (client: Client, conversationId: string, actionId: string) =>
  (await stored(client, conversationId)).find((m) => m.action?.id === actionId)?.action?.status;

test.describe('Assistant cards and General chat (API)', () => {
  test('a new card replaces only the one waiting in the same chat; Cancel replies in that chat', async ({ request }) => {
    const { anita, r, first, second } = await setup(request);
    const x = await bookPune(anita, r);
    const y = await bookPune(anita, r);
    const inFirst = await say(anita, cancelCard(x.number), { tripId: first.id });
    const conversationId = inFirst.conversationId as string;
    const inSecond = await say(anita, cancelCard(y.number), { conversationId, tripId: second.id });
    const inGeneral = await say(anita, cancelCard(y.number), { conversationId, general: true });
    for (const c of [inFirst, inSecond, inGeneral]) expect(await statusOf(anita, conversationId, c.action.id)).toBe('PENDING');
    expect(inGeneral.action.lines[0].label).not.toBe('Note');

    const again = await say(anita, cancelCard(x.number), { conversationId, tripId: first.id });
    expect(await statusOf(anita, conversationId, inFirst.action.id)).toBe('CANCELLED');
    expect(await statusOf(anita, conversationId, inSecond.action.id)).toBe('PENDING');
    expect(await statusOf(anita, conversationId, inGeneral.action.id)).toBe('PENDING');

    expect((await anita.post(`/assistant/actions/${again.action.id}/cancel`, {})).status()).toBe(200);
    const rows = await stored(anita, conversationId);
    expect(rows[rows.length - 1]).toMatchObject({ tripId: first.id });
    expect(rows[rows.length - 1]!.content).toContain('cancelled that');

    // Two cards for one shipment in two chats: once one is confirmed, the other is refused and changes nothing.
    expect((await anita.post(`/assistant/actions/${inSecond.action.id}/confirm`, {})).status()).toBe(200);
    const late = await anita.post(`/assistant/actions/${inGeneral.action.id}/confirm`, {});
    expect(late.status(), await late.text()).toBeGreaterThanOrEqual(400);
    expect(late.status()).toBeLessThan(500);
  });

  test('what is typed in General stays in General, also after Confirm; the Timeline groups as before', async ({ request }) => {
    const { anita, r, first } = await setup(request);
    const typed = await say(anita, first.number, { general: true });
    expect(typed.tripId ?? null).toBeNull();
    const conversationId = typed.conversationId as string;
    expect((await stored(anita, conversationId)).map((m) => [m.tripId, m.general])).toEqual([[null, true], [null, true]]);

    const open = await bookPune(anita, r);
    const card = await say(anita, cancelCard(open.number), { conversationId, general: true });
    expect((await anita.post(`/assistant/actions/${card.action.id}/confirm`, {})).status()).toBe(200);
    let rows = await stored(anita, conversationId);
    expect(rows.slice(0, 4).every((m) => m.general && m.tripId === null)).toBe(true);
    expect(rows[rows.length - 1]).toMatchObject({ tripId: open.id });

    await say(anita, first.number, { conversationId });
    rows = await stored(anita, conversationId);
    expect(rows.slice(-2).map((m) => [m.tripId, m.general])).toEqual([[first.id, undefined], [first.id, undefined]]);
  });

  test('a carrier that has not won a load sees the load API state on its label, never the trip status', async ({ request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const r = await refs(anita);
    const vijay = await asUser(request, USERS.carrier);
    const arjun = await asUser(request, USERS.otherCarrier);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar] });
    try {
      const make = async () => (await (await lane.book('BROADCAST')).json()).trip as { id: string; number: string };
      const [lost, passed, late] = [await make(), await make(), await make()];
      let conversationId = '';
      for (const t of [lost, passed, late]) conversationId = (await say(vijay, 'which shipment is this?', { tripId: t.id, ...(conversationId ? { conversationId } : {}) })).conversationId;
      const same = async (t: { id: string }, want?: string) => {
        const api = (await (await vijay.get(`/carrier/loads/${t.id}`)).json()).load.label as string;
        const label = (await stored(vijay, conversationId)).find((m) => m.tripId === t.id)!.trip!.status;
        expect(label).toBe(api);
        if (want) expect(label).toBe(want);
      };
      for (const t of [lost, passed, late]) await same(t); // while asked for a quote

      expect((await vijay.post(`/carrier/loads/${lost.id}/quote`, { amount: 18200 })).status()).toBe(200);
      await same(lost);
      expect((await arjun.post(`/carrier/loads/${lost.id}/quote`, { amount: 17000 })).status()).toBe(200);
      const quotes = (await (await anita.get(`/trips/${lost.id}`)).json()).trip.quotes as { id: string; carrier: string }[];
      const won = await anita.post(`/trips/${lost.id}/award`, { quoteId: quotes.find((q) => q.carrier === 'NorthStar Logistics')!.id, reason: 'Cheaper' });
      expect(won.status(), await won.text()).toBe(200);
      await same(lost, 'Not selected');

      expect((await carrierPasses(request, passed.number, r.kaveri, 'No truck')).status()).toBe(200);
      await same(passed);

      await expireQuotes(request, late.number);
      await same(late);
    } finally {
      await lane.restore();
    }
  });
});

/** New chat starts another conversation; a shipment's chat goes on. */
test.describe('Assistant shipment chats across conversations (API)', () => {
  test('a shipment chat remembers what was said in earlier conversations, for that user and shipment only', async ({ request }) => {
    const { anita, first, second } = await setup(request);
    const one = await say(anita, 'gate 4 is closed', { tripId: first.id });
    await say(anita, 'bring a tarpaulin', { tripId: second.id });
    const later = await say(anita, 'what did i say here?', { tripId: first.id }); // no conversationId: after New chat
    expect(later.conversationId).not.toBe(one.conversationId);
    expect(later.reply).toBe('Earlier here: gate 4 is closed');
    const karthik = await asUser(request, USERS.shipperExec);
    expect((await say(karthik, 'what did i say here?', { tripId: first.id })).reply).toBe('Earlier here: nothing');
  });

  test('a new card replaces the one waiting in that shipment chat from an earlier conversation; General keeps its own', async ({ request }) => {
    const { anita, r, first } = await setup(request);
    const x = await bookPune(anita, r);
    const general = await say(anita, cancelCard(x.number), { general: true });
    const before = await say(anita, cancelCard(x.number), { conversationId: general.conversationId, tripId: first.id });
    const after = await say(anita, cancelCard(x.number), { tripId: first.id });
    expect(await statusOf(anita, general.conversationId, before.action.id)).toBe('CANCELLED');
    expect(await statusOf(anita, general.conversationId, general.action.id)).toBe('PENDING');
    expect(await statusOf(anita, after.conversationId, after.action.id)).toBe('PENDING');
  });
});
