import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { awardedTrip, book, bookPune, carrierAccepts, integration, onTheRoad, otherCompanyTripNumber, ownLane, refs, reportAt, tomorrow } from './trips.helpers';
import { deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';
import { dayIn, freshShipper } from './assistant.simple.helpers';

/**
 * Natural-language layer (POST /assistant/understand), API level. The fake model answers from the rules engine in JSON
 * mode, so the whole model path (prompt, JSON, validate, resolve, decide) runs. Assertions are on structure and real
 * records (numbers, ids, states, entities), not on wording.
 */
type Client = Awaited<ReturnType<typeof asUser>>;
interface Reply {
  conversationId: string;
  understanding: { intent: string; entities: Record<string, unknown>; missing: string[]; ambiguous: boolean; confidence: number; needsConfirmation: boolean; source: 'model' | 'rules'; role: string };
  next: 'answer' | 'clarify' | 'retrieve' | 'workflow' | 'confirm' | 'chat';
  reply: string;
  options: { label: string; say?: string; run?: Record<string, unknown> }[];
  records?: { id: string; number: string; title: string; badge?: string }[];
  run?: Record<string, unknown> & { kind: string };
  action?: { id: string; kind: string; status: string; lines: { label: string; value: string }[] };
  href?: string;
}

async function ask(c: Client, message: string, extra: Record<string, unknown> = {}): Promise<Reply> {
  const res = await c.post('/assistant/understand', { message, ...extra });
  expect(res.status(), await res.text()).toBe(200);
  const body = (await res.json()) as Reply;
  expect(body.options.length, 'at most two options').toBeLessThanOrEqual(2);
  return body;
}
const sameConv = (r: Reply) => ({ conversationId: r.conversationId });
const tripOf = async (c: Client, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;
const loadOf = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load;
const confirm = (c: Client, id: string) => c.post(`/assistant/actions/${id}/confirm`);
const day2 = () => dayIn(2);

/** A fresh shipper company with exactly one shipment on the road. */
async function oneInTransit(request: APIRequestContext) {
  const user = await freshShipper(request);
  const client = await asUser(request, user);
  const lane = await ownLane(client, 1);
  const res = await client.post('/bookings', { ...lane.booking, pickupDate: tomorrow(), reportingAt: reportAt() });
  expect(res.status(), await res.text()).toBe(201);
  const trip = (await res.json()).trip as { id: string; number: string };
  expect((await carrierAccepts(request, trip.number, lane.carriers[0].id)).status()).toBe(200);
  expect((await integration.truck(request, trip.number)).status()).toBe(200);
  await integration.event(request, trip.number, 'LOADED', { eta: new Date(Date.now() + 86400_000).toISOString() });
  return { client, trip };
}

test.describe('NL understand: shipper', () => {
  test('a booking sentence starts the guided booking with the user words; entities are read', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const text = 'I want to send 5 tonnes of rice from Kochi to Thrissur tomorrow';
    const r = await ask(anita, text);
    expect(r.understanding).toMatchObject({ role: 'SHIPPER', intent: 'book_shipment', source: 'model', needsConfirmation: false });
    expect(r.understanding.entities).toMatchObject({ weight: 5, weightUnit: 'tonnes', material: 'rice', pickup: 'Kochi', drop: 'Thrissur', date: tomorrow() });
    expect(r.next).toBe('workflow');
    expect(r.run).toMatchObject({ kind: 'book', text });
    expect(r.action).toBeUndefined();
  });

  test('several details in one message are all picked up', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await ask(anita, 'Book a 32 ft container from Chennai to Bengaluru on 2027-01-05 at 10:30 for 12 tonnes of biscuits contract');
    expect(r.understanding.intent).toBe('book_shipment');
    expect(r.understanding.entities).toMatchObject({
      pickup: 'Chennai', drop: 'Bengaluru', date: '2027-01-05', time: '10:30', weight: 12, material: 'biscuits', sourcingMode: 'contract',
    });
    expect(String(r.understanding.entities.truckType)).toMatch(/32 ?ft/i);
    expect(r.next).toBe('workflow');
    expect(r.run?.kind).toBe('book');
  });

  test('"repeat my previous shipment" starts the repeat flow', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await ask(anita, 'repeat my previous shipment');
    expect(r.understanding.intent).toBe('repeat_shipment');
    expect(r.next).toBe('workflow');
    expect(r.run).toMatchObject({ kind: 'book', start: 'repeat' });
  });

  test('tracking by number returns the real shipment (own id) and focuses it', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await book(anita, await refs(anita));
    const r = await ask(anita, `where is ${trip.number}?`);
    expect(r.understanding).toMatchObject({ intent: 'track_shipment', entities: { shipmentNumber: trip.number } });
    expect(r.next).toBe('workflow');
    expect(r.run).toEqual({ kind: 'shipment', id: trip.id });
    expect(r.reply).toContain(trip.number);
    // The shipment is now the focus: "this one" resolves to it.
    const again = await ask(anita, 'what is the status of this shipment', sameConv(r));
    expect(again.run).toEqual({ kind: 'shipment', id: trip.id });
  });

  test('"where is my shipment?": one on the road answers directly, several ask which, none says so', async ({ request }) => {
    const { client, trip } = await oneInTransit(request);
    const one = await ask(client, 'where is my shipment?');
    expect(one.next).toBe('workflow');
    expect(one.run).toEqual({ kind: 'shipment', id: trip.id });
    expect(one.reply).toContain(trip.number);

    const none = await ask(await asUser(request, await freshShipper(request)), 'where is my shipment?');
    expect(none.next).toBe('answer');
    expect(none.records ?? []).toEqual([]);
    expect(none.run).toBeUndefined();

    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const a = await onTheRoad(request, anita, r);
    const b = await onTheRoad(request, anita, r);
    const many = await ask(anita, 'where is my shipment?');
    expect(many.next).toBe('clarify');
    expect(many.understanding.ambiguous).toBe(true);
    const numbers = many.records!.map((x) => x.number);
    expect(numbers.length).toBeGreaterThanOrEqual(2);
    expect(numbers.length).toBeLessThanOrEqual(6);
    expect(many.records!.every((x) => x.badge === 'In transit')).toBe(true);
    // Every record is Anita's own (the company's trip list has it).
    const mine = (await (await anita.get('/trips?days=0&tab=transit')).json()).trips as { number: string }[];
    for (const n of numbers) expect(mine.map((t) => t.number)).toContain(n);
    // Answering with one number continues the question.
    const pick = await ask(anita, b.number, sameConv(many));
    expect(pick.run).toMatchObject({ kind: 'shipment' });
    expect(pick.reply).toContain(b.number);
    expect(a.number).not.toBe(b.number);
  });

  test('"What is Contract Booking?" is answered directly from the knowledge, no card, no flow', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await ask(anita, 'What is Contract Booking?');
    expect(r.understanding.intent).toBe('general_question');
    expect(r.next).toBe('answer');
    expect(r.reply).toMatch(/contract carriers you pick, all at once/i);
    expect(r.run).toBeUndefined();
    expect(r.action).toBeUndefined();
    const b = await ask(anita, 'what is broadcast booking?');
    expect(b.reply).toMatch(/request for quotes/i);
  });

  test('a question in the middle of a booking is answered and the booking stays pending', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const start = await ask(anita, 'repeat my previous shipment');
    expect(start.run).toMatchObject({ kind: 'book', start: 'repeat' });
    const q = await ask(anita, 'What is Contract Booking?', sameConv(start));
    expect(q.next).toBe('answer');
    expect(q.reply).toMatch(/first carrier to accept/i);
    // "yes" still continues the repeat booking.
    const yes = await ask(anita, 'yes', sameConv(start));
    expect(yes.next).toBe('workflow');
    expect(yes.run).toMatchObject({ kind: 'book', start: 'repeat' });
  });

  test('a follow-up correction ("day after tomorrow instead") changes the date of the booking in progress', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const first = await ask(anita, 'Book a truck from Chakan to Medchal tomorrow');
    expect(first.understanding.entities).toMatchObject({ pickup: 'Chakan', drop: 'Medchal', date: tomorrow() });
    const fix = await ask(anita, 'day after tomorrow instead', sameConv(first));
    expect(fix.understanding.intent).toBe('book_shipment');
    expect(fix.understanding.entities).toMatchObject({ pickup: 'Chakan', drop: 'Medchal', date: day2() });
    expect(fix.next).toBe('workflow');
    expect(String(fix.run?.text)).toContain(day2());
    expect(String(fix.run?.text)).toContain('Chakan');
    expect(String(fix.run?.text)).not.toContain(tomorrow());
  });

  test('change the pickup date of a placed shipment: a card first, nothing changes until Confirm', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await book(anita, await refs(anita));
    const before = (await tripOf(anita, trip.id)).pickupDate;
    const r = await ask(anita, `change the pickup date of ${trip.number} to day after tomorrow`);
    expect(r.next).toBe('confirm');
    expect(r.understanding.needsConfirmation).toBe(true);
    expect(r.action).toMatchObject({ kind: 'EDIT_BOOKING', status: 'PENDING' });
    expect((await tripOf(anita, trip.id)).pickupDate).toBe(before);
    expect((await confirm(anita, r.action!.id)).status()).toBe(200);
    expect(String((await tripOf(anita, trip.id)).pickupDate)).toContain(day2());
  });

  test('a change the app cannot make is explained with a way forward; an awarded shipment refuses a date change', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r);
    const nope = await ask(anita, `change the truck type to 20ft container for ${trip.number}`);
    expect(nope.next).toBe('answer');
    expect(nope.action).toBeUndefined();
    expect(nope.href).toContain(trip.id);
    expect(nope.reply).toMatch(/pickup date, weight/i);

    const awarded = await awardedTrip(request, anita, r);
    const before = (await tripOf(anita, awarded.id)).pickupDate;
    const refused = await ask(anita, `change the pickup date of ${awarded.number} to day after tomorrow`);
    expect(refused.action).toBeUndefined();
    expect(refused.next).toBe('answer');
    expect(refused.reply.length).toBeGreaterThan(10);
    expect((await tripOf(anita, awarded.id)).pickupDate).toBe(before);
  });

  test('an incomplete request asks for what is missing: no shipment named lists the user’s own to pick from', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await book(anita, await refs(anita));
    const r = await ask(anita, 'change the booking date');
    expect(r.next).toBe('clarify');
    expect(r.understanding.ambiguous).toBe(true);
    expect(r.records!.length).toBeGreaterThan(0);
    const all = (await (await anita.get('/trips?days=0')).json()).trips as { number: string }[];
    for (const x of r.records!) expect(all.map((y) => y.number)).toContain(x.number);
    // Naming one continues the same request (it asks what to change, or prepares the card).
    const next = await ask(anita, t.number, sameConv(r));
    expect(['clarify', 'confirm']).toContain(next.next);

    // A cancellation without a reason asks for it, with at most two suggested reasons.
    const c = await ask(anita, `cancel ${t.number}`);
    expect(c.next).toBe('clarify');
    expect(c.options.length).toBeGreaterThan(0);
    expect((await tripOf(anita, t.id)).status).not.toBe('CANCELLED');
  });

  test('a cancel card is confirmed once; confirming the same card again is refused and nothing repeats', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await book(anita, await refs(anita));
    const r = await ask(anita, `cancel ${t.number} because the customer cancelled the order`);
    expect(r.action).toMatchObject({ kind: 'CANCEL_TRIP', status: 'PENDING' });
    expect((await tripOf(anita, t.id)).status).not.toBe('CANCELLED');
    expect((await confirm(anita, r.action!.id)).status()).toBe(200);
    expect((await tripOf(anita, t.id)).status).toBe('CANCELLED');
    const again = await confirm(anita, r.action!.id);
    expect(again.status()).toBeGreaterThanOrEqual(400);
    expect(again.status()).toBeLessThan(500);
    expect((await tripOf(anita, t.id)).status).toBe('CANCELLED');
  });

  test('"show more" continues the list; "the first one" and "this one" (focus) resolve to real shipments', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const api = await refs(anita);
    for (let n = ((await (await anita.get('/trips?days=0')).json()).total as number); n < 9; n++) await book(anita, api);
    const page1 = await ask(anita, 'show my shipments');
    expect(page1.next).toBe('retrieve');
    expect(page1.records!.length).toBe(6);
    expect(page1.options.map((o) => o.say)).toContain('show more');
    const page2 = await ask(anita, 'show more', sameConv(page1));
    expect(page2.records!.length).toBeGreaterThan(0);
    const seen = new Set(page1.records!.map((x) => x.number));
    for (const x of page2.records!) expect(seen.has(x.number)).toBe(false);
    // "the first one" of the latest page.
    const first = await ask(anita, 'status of the first one', sameConv(page1));
    expect(first.run).toEqual({ kind: 'shipment', id: page2.records![0].id });
    // The browser's open shipment (focus) is "this one".
    const focused = await ask(anita, 'where is this one?', { focus: page1.records![2].number });
    expect(focused.run).toEqual({ kind: 'shipment', id: page1.records![2].id });
  });

  test('another company’s number (typed or as focus) is "not found", leaks nothing and is not kept as the focus', async ({ request }) => {
    const foreign = await otherCompanyTripNumber(request);
    const lakshmi = await asUser(request, USERS.demoHead);
    const r = await ask(lakshmi, `where is ${foreign}?`);
    expect(r.next).toBe('answer');
    expect(r.run).toBeUndefined();
    expect(r.records ?? []).toEqual([]);
    expect(r.reply).toMatch(/couldn.t find|not found|no shipment/i);
    expect(JSON.stringify(r)).not.toMatch(/Ambattur|Hosur|Sunrise/);
    // The next turn does not inherit it as "this one".
    const next = await ask(lakshmi, 'what is the status of this shipment', sameConv(r));
    expect(next.run?.id).not.toBeDefined();
    expect(JSON.stringify(next)).not.toContain(`"number":"${foreign}"`);
    // A foreign number sent as the browser's focus behaves the same.
    const viaFocus = await ask(lakshmi, 'where is this one?', { focus: foreign });
    expect(viaFocus.run?.kind).not.toBe('shipment');
    expect(viaFocus.reply).not.toMatch(/Ambattur|Hosur|Sunrise/);
    const after = await ask(lakshmi, 'where is this one?', sameConv(viaFocus));
    expect(after.run?.kind).not.toBe('shipment');
  });

  test('another user’s conversationId is 404 (same company and other company); bad input is 400', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const mine = await ask(anita, 'hello');
    const karthik = await asUser(request, USERS.shipperExec);
    const meera = await asUser(request, USERS.otherShipper);
    expect((await karthik.post('/assistant/understand', { message: 'hi', conversationId: mine.conversationId })).status()).toBe(404);
    expect((await meera.post('/assistant/understand', { message: 'hi', conversationId: mine.conversationId })).status()).toBe(404);
    expect((await anita.post('/assistant/understand', { message: 'hi', conversationId: 'does-not-exist' })).status()).toBe(404);
    expect((await anita.post('/assistant/understand', { message: '   ' })).status()).toBe(400);
    expect((await anita.post('/assistant/understand', { message: 'hi', source: 'telepathy' })).status()).toBe(400);
    expect((await ask(anita, 'hi', { source: 'voice' })).understanding.intent).toBe('greeting');
  });

  test('role separation: a shipper only gets shipper intents; a carrier only gets carrier intents', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const carrierOnly = ['accept_request', 'decline_request', 'assign_truck', 'update_trip_status', 'report_problem', 'upload_pod', 'find_requests', 'list_trips', 'pending_documents'];
    for (const m of ['Accept SH-1042', 'assign KL08AB1234 to SH-1042', 'my truck has broken down', 'show my new requests']) {
      const r = await ask(anita, m);
      expect(carrierOnly, m).not.toContain(r.understanding.intent);
      expect(r.understanding.role).toBe('SHIPPER');
      expect(r.action, m).toBeUndefined();
    }
    const vijay = await asUser(request, USERS.carrier);
    for (const m of ['I want to send 5 tonnes of rice from Kochi to Thrissur', 'repeat my previous shipment', 'cancel SH-1042 because wrong details']) {
      const r = await ask(vijay, m);
      expect(['book_shipment', 'repeat_shipment', 'cancel_shipment', 'change_booking'], m).not.toContain(r.understanding.intent);
      expect(r.understanding.role).toBe('CARRIER');
      expect(r.action, m).toBeUndefined();
      expect(r.run?.kind, m).not.toBe('book');
    }
  });

  test('model failures fall back to the rules: bad JSON, a timeout and wrong types still give the same answer', async ({ request }) => {
    test.setTimeout(60_000);
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await book(anita, await refs(anita));
    const normal = await ask(anita, `where is ${trip.number}?`);
    expect(normal.understanding.source).toBe('model');
    for (const hook of ['[[fake:bad-json]]', '[[fake:wrong]]', '[[fake:slow]]']) {
      const t0 = Date.now();
      const r = await ask(anita, `${hook} where is ${trip.number}?`);
      expect(r.understanding.source, hook).toBe('rules');
      expect(r.run, hook).toEqual({ kind: 'shipment', id: trip.id });
      if (hook === '[[fake:slow]]') expect(Date.now() - t0, 'timeout is 8 s').toBeLessThan(15_000);
    }
  });

  test('an unclear message is handed to the AI chat, not guessed (no card, no flow)', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await ask(anita, 'purple monkey dishwasher');
    expect(r.next).toBe('chat');
    expect(r.reply).toBe('');
    expect(r.action).toBeUndefined();
  });

  test('"yes" with nothing pending does not act: it goes to the chat', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await ask(anita, 'yes');
    expect(r.next).toBe('chat');
    expect(r.action).toBeUndefined();
  });
});

test.describe('NL understand: carrier', () => {
  test('available requests: all, by route and by date, each a real offered shipment', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await bookPune(anita, r);
    await bookPune(anita, r);
    const divya = await asUser(request, USERS.carrierTraffic);
    const all = await ask(divya, 'Show my new requests');
    expect(all.understanding).toMatchObject({ role: 'CARRIER', intent: 'find_requests' });
    expect(all.next).toBe('retrieve');
    expect(all.run).toMatchObject({ kind: 'cLoads', view: 'offers' });
    expect(all.reply).toMatch(/\d+ new shipments?/);

    const byRoute = await ask(divya, 'Are there new requests from Pune to Hyderabad?');
    expect(byRoute.understanding.entities).toMatchObject({ pickup: 'Pune', drop: 'Hyderabad' });
    expect(byRoute.next).toBe('retrieve');
    expect(byRoute.records!.map((x) => x.number)).toContain(trip.number);
    for (const x of byRoute.records!) expect((await loadOf(divya, x.id)).panel).toBe('offer');
    expect(byRoute.records!.every((x) => /Pune/.test(x.title) && /Hyderabad/.test(x.title))).toBe(true);

    const wrong = await ask(divya, 'new requests from Kochi to Thrissur');
    expect(wrong.records ?? []).toEqual([]);
    expect(wrong.next).toBe('answer');

    const byDate = await ask(divya, `new requests on ${tomorrow()} from Pune`);
    expect(byDate.understanding.entities).toMatchObject({ date: tomorrow() });
    expect(byDate.records!.map((x) => x.number)).toContain(trip.number);
    const noDate = await ask(divya, 'new requests on 2031-01-01 from Pune');
    expect(noDate.records ?? []).toEqual([]);
  });

  test('details and the offered rate of a request are the real contract rate', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const rate = await ask(divya, `What is the offered rate for ${trip.number}?`);
    expect(rate.understanding.intent).toBe('view_shipment');
    expect(rate.reply).toContain('38,500');
    expect(rate.records![0]).toMatchObject({ id: trip.id, number: trip.number });
    const detail = await ask(divya, `details of ${trip.number}`);
    expect(detail.reply).toContain(trip.number);
    expect(detail.reply).toMatch(/Pune to Hyderabad/);
    // "this one" through the open shipment (focus).
    const focus = await ask(divya, 'what is the rate of this one', { focus: trip.number });
    expect(focus.records![0].number).toBe(trip.number);
    expect(focus.reply).toContain('38,500');
  });

  test('accept prepares a PENDING card only; the status changes only after Confirm; a second Confirm is refused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const r = await ask(divya, `Accept ${trip.number}`);
    expect(r.understanding).toMatchObject({ intent: 'accept_request', needsConfirmation: true });
    expect(r.next).toBe('confirm');
    expect(r.action).toMatchObject({ kind: 'ACCEPT_OFFER', status: 'PENDING' });
    expect((await loadOf(divya, trip.id)).panel).toBe('offer');
    expect((await tripOf(anita, trip.id)).status).not.toBe('AWARDED');
    const ok = await confirm(divya, r.action!.id);
    expect(ok.status(), await ok.text()).toBe(200);
    expect((await loadOf(divya, trip.id)).panel).toBe('won');
    expect((await tripOf(anita, trip.id)).status).toBe('AWARDED');
    expect((await confirm(divya, r.action!.id)).status()).toBeGreaterThanOrEqual(400);
    expect((await loadOf(divya, trip.id)).panel).toBe('won');
  });

  test('accounts role is refused for accept: no card, nothing changes', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    const suresh = await asUser(request, USERS.carrierAccounts);
    const r = await ask(suresh, `Accept ${trip.number}`);
    expect(r.action).toBeUndefined();
    expect(r.next).toBe('answer');
    expect(r.reply).toMatch(/owner or traffic manager/i);
    expect((await loadOf(await asUser(request, USERS.carrierTraffic), trip.id)).panel).toBe('offer');
  });

  test('assign by registration: the truck is carried into the assign step; truck and driver prepare the card', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const f = await freshFleet(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const bare = await ask(divya, `Who is available to drive ${trip.number}?`);
    expect(bare.understanding.intent).toBe('assign_truck');
    expect(bare.run).toEqual({ kind: 'cAssign', id: trip.id });
    expect(bare.reply).toContain(f.driver.name);

    const byTruck = await ask(divya, `Assign ${f.truck.number} to ${trip.number}`);
    expect(byTruck.understanding.entities.truckNumber).toBeTruthy();
    expect(byTruck.run).toMatchObject({ kind: 'cAssign', id: trip.id });
    expect(String(byTruck.run!.truck).replace(/[^A-Z0-9]/gi, '')).toBe(f.truck.number.replace(/[^A-Z0-9]/gi, ''));
    expect((await loadOf(divya, trip.id)).panel).toBe('won');

  });

  test('assign truck and driver by registration and name prepares the card (assignment only on Confirm)', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const f = await freshFleet(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const both = await ask(divya, `Assign ${f.truck.number} with driver ${f.driver.name} to ${trip.number}`);
    expect(both.action, `no card; reply: ${both.reply}`).toMatchObject({ kind: 'ASSIGN_TRUCK', status: 'PENDING' });
    expect((await loadOf(divya, trip.id)).panel).toBe('won');
    expect((await confirm(divya, both.action!.id)).status()).toBe(200);
    expect((await loadOf(divya, trip.id)).execution.driverName).toBe(f.driver.name);
  });

  test('active trips list the carrier’s own shipments on the road', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const r = await ask(divya, 'Show my active trips');
    expect(r.understanding.intent).toBe('list_trips');
    expect(r.next).toBe('retrieve');
    const all = [...(r.records ?? [])];
    if (!all.some((x) => x.number === trip.number)) {
      const more = await ask(divya, 'trips in transit');
      all.push(...(more.records ?? []));
    }
    expect(all.map((x) => x.number)).toContain(trip.number);
    for (const x of all) expect(['won', 'assigned', 'ready', 'transit', 'hold']).toContain((await loadOf(divya, x.id)).panel);
    const transit = await ask(divya, 'trips in transit');
    for (const x of transit.records ?? []) expect((await loadOf(divya, x.id)).panel).toBe('transit');
  });

  test('status update: "reached pickup" prepares a card, Confirm records it; a step out of order is refused with the action’s message', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const ready = await readyTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const bad = await ask(divya, `Reached drop for ${ready.number}`);
    // The card may be prepared, but the step is refused (with the action's own message) and nothing is recorded.
    if (bad.action) {
      const refused = await confirm(divya, bad.action.id);
      expect(refused.status(), 'Reached drop before Reached pickup must be refused').toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(await refused.json())).toMatch(/pickup|transit|order|first/i);
    } else {
      expect(bad.next).toBe('answer');
      expect(bad.reply).toMatch(/pickup|transit|order|first/i);
    }
    expect((await loadOf(divya, ready.id)).execution.tracking.reachedDrop).toBeFalsy();
    expect((await loadOf(divya, ready.id)).execution.tracking.reachedPickup).toBeFalsy();

    const r = await ask(divya, `Reached pickup for ${ready.number}`);
    expect(r.understanding.intent).toBe('update_trip_status');
    expect(r.action).toMatchObject({ kind: 'ADD_TRIP_EVENT', status: 'PENDING' });
    expect((await loadOf(divya, ready.id)).execution.tracking.reachedPickup).toBeFalsy();
    expect((await confirm(divya, r.action!.id)).status()).toBe(200);
    expect((await loadOf(divya, ready.id)).execution.tracking.reachedPickup).toBe(true);
    // Recorded once: the same step again is not prepared.
    const again = await ask(divya, `Reached pickup for ${ready.number}`);
    expect(again.action).toBeUndefined();
  });

  test('pending PODs list the delivered shipments; "upload POD" opens the existing POD form for that shipment', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const list = await ask(divya, 'Which PODs are pending?');
    expect(list.understanding.intent).toBe('pending_documents');
    expect(list.records!.map((x) => x.number)).toContain(trip.number);
    const up = await ask(divya, `Upload POD for ${trip.number}`);
    expect(up.understanding.intent).toBe('upload_pod');
    expect(up.next).toBe('workflow');
    expect(up.run).toEqual({ kind: 'cForm', id: trip.id, form: 'pod' });
    expect(up.action).toBeUndefined();
  });

  test('report a breakdown prepares a card; Confirm puts the shipment on hold; it then shows under unresolved exceptions', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const r = await ask(divya, `My truck has broken down, clutch failed near Solapur on ${trip.number}`);
    expect(r.understanding).toMatchObject({ intent: 'report_problem' });
    expect(r.action).toMatchObject({ kind: 'REPORT_PROBLEM', status: 'PENDING' });
    expect(JSON.stringify(r.action!.lines)).toMatch(/breakdown/i);
    expect((await loadOf(divya, trip.id)).panel).toBe('transit');
    expect((await confirm(divya, r.action!.id)).status()).toBe(200);
    const after = await loadOf(divya, trip.id);
    expect(after.panel).toBe('hold');
    expect(after.execution.exception).toMatchObject({ kind: 'BREAKDOWN' });
    const list = await ask(divya, 'Show unresolved exceptions');
    expect(list.understanding.intent).toBe('list_problems');
    expect(list.records!.map((x) => x.number)).toContain(trip.number);
  });

  test('incomplete or ambiguous: no number with several candidates asks which; naming one continues; a correction fixes the kind', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const api = await refs(anita);
    const a = await bookPune(anita, api);
    const b = await bookPune(anita, api);
    const divya = await asUser(request, USERS.carrierTraffic);
    const q = await ask(divya, 'I want to accept this shipment');
    expect(q.next).toBe('clarify');
    expect(q.understanding).toMatchObject({ ambiguous: true });
    expect(q.records!.length).toBeGreaterThanOrEqual(2);
    expect(q.records!.length).toBeLessThanOrEqual(6);
    expect(q.records!.map((x) => x.number)).toEqual(expect.arrayContaining([a.number, b.number]));
    // "no, <number>": the answer continues the accept request for that shipment (a card, nothing changed yet).
    const pick = await ask(divya, `no, ${b.number}`, sameConv(q));
    expect(pick.action).toMatchObject({ kind: 'ACCEPT_OFFER', status: 'PENDING' });
    expect(pick.action!.lines.some((l) => l.value.includes(b.number)) || pick.reply.includes(b.number)).toBe(true);
    expect((await loadOf(divya, b.id)).panel).toBe('offer');

    // Problem without a kind, then the corrected kind.
    const road = await loadedTrip(request, anita, api);
    const p1 = await ask(divya, `report a problem on ${road.number}`);
    expect(p1.next).toBe('clarify');
    expect(p1.action).toBeUndefined();
    const p2 = await ask(divya, 'it was an accident, a car hit us', sameConv(p1));
    expect(p2.action).toMatchObject({ kind: 'REPORT_PROBLEM', status: 'PENDING' });
    expect(JSON.stringify(p2.action!.lines)).toMatch(/accident/i);
  });

  // PRODUCT BUG (reported): carrier correction with a pending report_problem is read as "pickup or drop?" (mergeContext/applyField).
  test('a typed correction ("make it a breakdown instead") changes the kind of the problem in progress', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const road = await loadedTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const p1 = await ask(divya, `report a problem on ${road.number}`);
    expect(p1.next).toBe('clarify');
    const p2 = await ask(divya, 'make it a breakdown instead, engine failed', sameConv(p1));
    expect(p2.reply).not.toMatch(/pickup or the drop/i);
    expect(p2.action, p2.reply).toMatchObject({ kind: 'REPORT_PROBLEM', status: 'PENDING' });
    expect(JSON.stringify(p2.action!.lines)).toMatch(/breakdown/i);
  });

  test('another carrier’s or company’s shipment number is "not found", leaks nothing, and does not stay as the focus', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const arjun = await asUser(request, USERS.otherCarrier);
    for (const m of [`details of ${trip.number}`, `where is ${trip.number}`, `Accept ${trip.number}`, `my truck has broken down on ${trip.number}`, `Reached pickup for ${trip.number}`]) {
      const r = await ask(arjun, m);
      expect(r.action, m).toBeUndefined();
      expect(r.next, m).toBe('answer');
      expect(r.reply, m).toMatch(/no shipment .* found/i);
      expect(r.records ?? [], m).toEqual([]);
      expect(JSON.stringify(r), m).not.toMatch(/Kaveri|Solapur|Hyderabad|Pune|Chakan|Medchal|38,500|TN\d\d/);
    }
    const first = await ask(arjun, `details of ${trip.number}`);
    const next = await ask(arjun, 'what is the rate of this one', sameConv(first));
    expect(JSON.stringify(next)).not.toContain(trip.number.replace('SH-', 'SH-') + '"');
    // It may ask "which one?" with the carrier's own shipments, never the other company's.
    for (const x of next.records ?? []) {
      expect(x.number).not.toBe(trip.number);
      expect((await arjun.get(`/carrier/loads/${x.id}`)).status()).toBe(200);
    }
    expect((await arjun.get(`/carrier/loads/${trip.id}`)).status()).toBe(404);
    const viaFocus = await ask(arjun, 'details of this one', { focus: trip.number });
    expect(viaFocus.records ?? []).toEqual([]);
    expect(JSON.stringify(viaFocus)).not.toMatch(/Hyderabad|Kaveri/);
    // The shipper's own number is likewise not a carrier's shipment from another company.
    const demo = await asUser(request, USERS.demoHead);
    expect((await ask(demo, `where is ${trip.number}`)).run).toBeUndefined();
  });

  test('"show more" pages a carrier list; "this one" and "the first one" resolve to the carrier’s own shipments', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const api = await refs(anita);
    for (let i = 0; i < 8; i++) await bookPune(anita, api);
    const divya = await asUser(request, USERS.carrierTraffic);
    const p1 = await ask(divya, 'new requests from Pune to Hyderabad');
    expect(p1.records!.length).toBe(6);
    expect(p1.options.map((o) => o.say)).toContain('show more');
    const p2 = await ask(divya, 'show more', sameConv(p1));
    expect(p2.records!.length).toBeGreaterThan(0);
    const seen = new Set(p1.records!.map((x) => x.number));
    for (const x of p2.records!) expect(seen.has(x.number)).toBe(false);
  });

  test('"the first one" resolves to the first shipment of the last carrier list', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const api = await refs(anita);
    for (let i = 0; i < 3; i++) await bookPune(anita, api);
    const divya = await asUser(request, USERS.carrierTraffic);
    const p1 = await ask(divya, 'new requests from Pune to Hyderabad');
    const first = await ask(divya, 'rate of the first one', sameConv(p1));
    expect(first.records![0].number).toBe(p1.records![0].number);
  });

  test('role separation and fallbacks for a carrier: bad JSON and timeout keep working through the rules', async ({ request }) => {
    test.setTimeout(60_000);
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    for (const hook of ['[[fake:bad-json]]', '[[fake:slow]]', '[[fake:wrong]]']) {
      const r = await ask(divya, `${hook} details of ${trip.number}`);
      expect(r.understanding.source, hook).toBe('rules');
      expect(r.records![0].id, hook).toBe(trip.id);
    }
    const greet = await ask(divya, 'hi');
    expect(greet.understanding.intent).toBe('greeting');
    expect(greet.options.length).toBeLessThanOrEqual(2);
  });
});
