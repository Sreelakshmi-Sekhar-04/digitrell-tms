import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, apiLogin, asUser, uniq } from './helpers';
import { PRIYA, deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';
import {
  awardedTrip, book, bookPune, carrierAccepts, carrierPasses, deliveredTrip, expireQuotes, integration, refs, setPolicy,
} from './trips.helpers';

// Workflow actions of the chat assistant (shipper and carrier), run against the deterministic fake model.
// Every action is prepared by chat (a card, nothing changed), then confirmed; state is built and checked with the screen APIs.

type Client = Awaited<ReturnType<typeof asUser>>;
type Action = { id: string; kind: string; status: string; result?: { message: string; tripId?: string; tripNumber?: string; claimNumber?: string } };

const chat = async (c: Client, message: string, extra: Record<string, unknown> = {}) => {
  const res = await c.post('/assistant/messages', { message, ...extra });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as { reply: string; toolsUsed: string[]; action?: Action | null };
};
/** Prepares an action by chat and checks the card is PENDING. */
const prepare = async (c: Client, message: string, kind: string) => {
  const body = await chat(c, message);
  expect(body.action, body.reply).toBeTruthy();
  expect(body.action).toMatchObject({ kind, status: 'PENDING' });
  return body.action as Action;
};
/** A refused prepare: no card, and the reply says why. */
const refused = async (c: Client, message: string, why: RegExp) => {
  const body = await chat(c, message);
  expect(body.action ?? null, body.reply).toBeNull();
  expect(body.reply).toMatch(why);
  expect(body.reply).not.toContain('{');
  return body;
};
const confirm = (c: Client, a: Action) => c.post(`/assistant/actions/${a.id}/confirm`);
const confirmed = async (c: Client, a: Action) => {
  const res = await confirm(c, a);
  expect(res.status(), await res.text()).toBe(200);
  const done = await res.json();
  expect(done.status).toBe('CONFIRMED');
  expect(done.result.message).toBeTruthy();
  return done as Action;
};
const errCode = async (res: { json(): Promise<any> }) => (await res.json()).error.code as string;

const shipperTrip = async (c: Client, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;
const loadOf = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load;

/** Delivered trip with the POD accepted and the carrier's invoice (₹43,800, billing asks first): waiting in the approvals inbox. */
async function invoicedTrip(request: APIRequestContext, anita: Client) {
  await setPolicy(anita);
  const trip = await deliveredTrip(request, anita, await refs(anita));
  await integration.pod(request, trip.number);
  const invoiceNo = `INV-${uniq().toUpperCase()}`;
  expect((await integration.invoice(request, trip.number, { number: invoiceNo, freight: 43800 })).status()).toBe(200);
  return { ...trip, invoiceNo };
}

test.describe('Shipper assistant actions (API)', () => {
  test('cancel trip: card, confirm cancels the trip', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await book(anita, await refs(anita));
    const action = await prepare(anita, `cancel: trip=${trip.number}; reason=NO_SUITABLE_QUOTE`, 'CANCEL_TRIP');
    expect((await shipperTrip(anita, trip.id)).status).not.toBe('CANCELLED'); // the card changed nothing
    const done = await confirmed(anita, action);
    expect(done.result).toMatchObject({ tripId: trip.id, tripNumber: trip.number });
    const t = await shipperTrip(anita, trip.id);
    expect(t.status).toBe('CANCELLED');
    expect(t.cancelled.reason).toContain('No suitable quote');
  });

  test('extend deadline: confirm gives the offered carrier more time', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await book(anita, await refs(anita));
    const before = new Date((await shipperTrip(anita, trip.id)).quoteDeadline).getTime();
    const action = await prepare(anita, `extend: trip=${trip.number}; hours=2`, 'EXTEND_DEADLINE');
    await confirmed(anita, action);
    const t = await shipperTrip(anita, trip.id);
    expect(new Date(t.quoteDeadline).getTime()).toBeGreaterThanOrEqual(before + 2 * 3600_000 - 1000);
    expect(t.activity[0].text).toBe('Response time extended by 2 h');
  });

  test('send again: after no carrier accepted, confirm restarts the offers', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r);
    await carrierPasses(request, trip.number, r.deccan);
    await expireQuotes(request, trip.number);
    await carrierPasses(request, trip.number, r.northstar, 'Rate too low');
    expect((await shipperTrip(anita, trip.id)).noCarrierAccepted).toBe(true);

    const action = await prepare(anita, `send_again: trip=${trip.number}`, 'SEND_AGAIN');
    expect((await shipperTrip(anita, trip.id)).noCarrierAccepted).toBe(true);
    await confirmed(anita, action);
    expect((await shipperTrip(anita, trip.id)).noCarrierAccepted).toBe(false);
  });

  test('approvals inbox: approve one invoice item and reject another', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const a = await invoicedTrip(request, anita);
    const b = await invoicedTrip(request, anita);

    const approve = await prepare(anita, `approve: ref=${a.invoiceNo}`, 'APPROVE_ITEM');
    expect((await shipperTrip(anita, a.id)).invoice.status).toBe('RECEIVED');
    await confirmed(anita, approve);
    expect((await shipperTrip(anita, a.id)).invoice.status).toBe('APPROVED');

    const reject = await prepare(anita, `reject: ref=${b.invoiceNo}; reason=Freight does not match`, 'REJECT_ITEM');
    await confirmed(anita, reject);
    const t = await shipperTrip(anita, b.id);
    expect(t.invoice.status).not.toBe('RECEIVED');
    expect((await (await anita.get('/approvals')).json()).approvals.some((i: { ref: string }) => i.ref === b.invoiceNo)).toBe(false);
  });

  test('accept POD: a POD that needed review is accepted', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await deliveredTrip(request, anita, await refs(anita));
    expect((await integration.pod(request, trip.number, { qrMatched: false })).status()).toBe(200);
    expect((await shipperTrip(anita, trip.id)).status).toBe('DELIVERED');
    const action = await prepare(anita, `accept_pod: trip=${trip.number}`, 'ACCEPT_POD');
    await confirmed(anita, action);
    expect((await shipperTrip(anita, trip.id)).status).toBe('POD_RECEIVED');
  });

  test('claims: raise one by chat, then withdraw it by chat', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await deliveredTrip(request, anita, await refs(anita), 2);
    const raise = await prepare(
      anita,
      `claim: trip=${trip.number}; kind=DAMAGE; qty=2; unitValue=1600; description=2 cartons crushed`,
      'RAISE_CLAIM',
    );
    expect((await shipperTrip(anita, trip.id)).claims ?? []).toHaveLength(0);
    const done = await confirmed(anita, raise);
    const claimNumber = done.result!.claimNumber!;
    expect(claimNumber).toBeTruthy();
    const claims = (await shipperTrip(anita, trip.id)).claims as { number: string; amount: number }[];
    expect(claims.find((c) => c.number === claimNumber)).toMatchObject({ amount: 3200 });

    const withdraw = await prepare(anita, `withdraw_claim: claim=${claimNumber}`, 'WITHDRAW_CLAIM');
    await confirmed(anita, withdraw);
    const after = (await shipperTrip(anita, trip.id)).claims as { number: string; status: string }[];
    expect(after.find((c) => c.number === claimNumber)!.status).toBe('WITHDRAWN');
  });

  test('approve invoice, query invoice, record payment', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const q = await invoicedTrip(request, anita);
    const query = await prepare(anita, `query_invoice: trip=${q.number}; reason=Freight does not match`, 'QUERY_INVOICE');
    await confirmed(anita, query);
    expect((await shipperTrip(anita, q.id)).invoice.status).toBe('QUERIED');

    const p = await invoicedTrip(request, anita);
    const approve = await prepare(anita, `approve_invoice: trip=${p.number}`, 'APPROVE_INVOICE');
    await confirmed(anita, approve);
    expect((await shipperTrip(anita, p.id)).invoice.status).toBe('APPROVED');

    const pay = await prepare(anita, `pay: trip=${p.number}; mode=UPI; reference=UTR${uniq()}; amount=43800`, 'RECORD_PAYMENT');
    await confirmed(anita, pay);
    const t = await shipperTrip(anita, p.id);
    expect(t.invoice).toMatchObject({ status: 'PAID', paymentMode: 'UPI' });
    expect(t.status).toBe('CLOSED');
  });

  test('a wrong amount on a payment is refused with no card', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const p = await invoicedTrip(request, anita);
    expect((await anita.post(`/trips/${p.id}/invoice/approve`)).status()).toBe(200);
    await refused(anita, `pay: trip=${p.number}; mode=UPI; reference=UTR${uniq()}; amount=40000`, /invoice total/i);
    expect((await shipperTrip(anita, p.id)).invoice.status).toBe('APPROVED');
  });
});

test.describe('Shipper assistant refusals and stale cards (API)', () => {
  test('a booking executive cannot approve: prepare refuses and nothing is approved', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const karthik = await asUser(request, USERS.shipperExec);
    const trip = await invoicedTrip(request, anita);
    await refused(karthik, `approve_invoice: trip=${trip.number}`, /./);
    await refused(karthik, `approve: ref=${trip.invoiceNo}`, /./);
    expect((await shipperTrip(anita, trip.id)).invoice.status).toBe('RECEIVED');
  });

  test('an approver above their limit is refused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const priya = await asUser(request, PRIYA);
    const trip = await invoicedTrip(request, anita); // ₹43,800, Priya's limit is ₹40,000
    await refused(priya, `approve_invoice: trip=${trip.number}`, /approval limit/i);
    expect((await shipperTrip(anita, trip.id)).invoice.status).toBe('RECEIVED');
  });

  test('another company cannot prepare actions on a trip (not found, no card)', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const trip = await book(anita, await refs(anita));
    await refused(meera, `cancel: trip=${trip.number}; reason=OTHER_MODE`, /not found|no trip/i);
  });

  test('stale invoice card: the invoice changes between prepare and confirm, so confirm is a 409 ACTION_STALE', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await invoicedTrip(request, anita);
    const action = await prepare(anita, `approve_invoice: trip=${trip.number}`, 'APPROVE_INVOICE');
    expect((await anita.post(`/trips/${trip.id}/invoice/query`, { reason: 'Please recheck' })).status()).toBe(200);
    const res = await confirm(anita, action);
    expect(res.status()).toBe(409);
    expect(await errCode(res)).toBe('ACTION_STALE');
    expect((await shipperTrip(anita, trip.id)).invoice.status).toBe('QUERIED');
  });

  test('stale trip card: a carrier accepts after the cancel card was prepared, so confirm is a 409 ACTION_STALE', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await book(anita, await refs(anita));
    const action = await prepare(anita, `cancel: trip=${trip.number}; reason=ORDER_CANCELLED`, 'CANCEL_TRIP');
    expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    const res = await confirm(anita, action);
    expect(res.status()).toBe(409);
    expect(await errCode(res)).toBe('ACTION_STALE');
    expect((await shipperTrip(anita, trip.id)).status).toBe('AWARDED');
  });

  test('double payment race: the invoice is paid on the screen after the card, so Confirm is a 409 and one payment stays', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await invoicedTrip(request, anita);
    expect((await anita.post(`/trips/${trip.id}/invoice/approve`)).status()).toBe(200);
    const chatRef = `CHAT-${uniq()}`;
    const screenRef = `SCREEN-${uniq()}`;
    const action = await prepare(anita, `pay: trip=${trip.number}; mode=UPI; reference=${chatRef}`, 'RECORD_PAYMENT');
    expect((await anita.post(`/trips/${trip.id}/invoice/pay`, { mode: 'UPI', reference: screenRef })).status()).toBe(200);

    const res = await confirm(anita, action);
    expect(res.status()).toBe(409);
    const t = await shipperTrip(anita, trip.id);
    expect(t.invoice).toMatchObject({ status: 'PAID', paymentRef: screenRef });
    const payments = (t.activity as { text: string }[]).filter((a) => /paid|payment/i.test(a.text));
    expect(payments, JSON.stringify(t.activity)).toHaveLength(1);
  });

  test('two confirms at once: one 200 and one 409, one payment recorded', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await invoicedTrip(request, anita);
    expect((await anita.post(`/trips/${trip.id}/invoice/approve`)).status()).toBe(200);
    const ref = `RACE-${uniq()}`;
    const action = await prepare(anita, `pay: trip=${trip.number}; mode=UPI; reference=${ref}`, 'RECORD_PAYMENT');
    const [a, b] = await Promise.all([confirm(anita, action), confirm(anita, action)]);
    expect([a.status(), b.status()].sort(), `${await a.text()} | ${await b.text()}`).toEqual([200, 409]);
    const t = await shipperTrip(anita, trip.id);
    expect(t.invoice).toMatchObject({ status: 'PAID', paymentRef: ref });
    expect((t.activity as { text: string }[]).filter((x) => /paid|payment/i.test(x.text))).toHaveLength(1);
  });

  test('audit rows with channel "assistant" and the action id are not exposed by the activity API', async () => {
    test.skip(true, 'GET /activity maps rows to text and drops the audit data, so channel and actionId cannot be read through the API');
  });
});

test.describe('Carrier assistant actions (API)', () => {
  /** A Pune load the carrier (Kaveri) holds an open offer for. */
  const offered = async (request: APIRequestContext) => {
    const anita = await asUser(request, USERS.shipperHead);
    return { anita, trip: await bookPune(anita, await refs(anita)) };
  };

  test('accept offer: confirm awards the load', async ({ request }) => {
    const { anita, trip } = await offered(request);
    const vijay = await asUser(request, USERS.carrier);
    const action = await prepare(vijay, `ACCEPT_OFFER: number=${trip.number}`, 'ACCEPT_OFFER');
    expect((await shipperTrip(anita, trip.id)).status).not.toBe('AWARDED');
    const done = await confirmed(vijay, action);
    expect(done.result).toMatchObject({ tripId: trip.id, tripNumber: trip.number });
    expect((await shipperTrip(anita, trip.id)).status).toBe('AWARDED');
    expect((await loadOf(vijay, trip.id)).panel).toBe('won');
  });

  test('list_loads view=offers reads the open offers (no card)', async ({ request }) => {
    const { trip } = await offered(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const body = await chat(divya, 'list_loads: view=offers');
    expect(body.action ?? null).toBeNull();
    expect(body.reply).toContain(trip.number);
  });

  test('decline offer: confirm passes the load on', async ({ request }) => {
    const { trip } = await offered(request);
    const vijay = await asUser(request, USERS.carrier);
    const action = await prepare(vijay, `DECLINE_OFFER: number=${trip.number}; reason=No truck free`, 'DECLINE_OFFER');
    await confirmed(vijay, action);
    expect((await loadOf(vijay, trip.id)).panel).not.toBe('offer');
  });

  test('assign truck: confirm assigns; expired papers are refused with no card', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    const f = await freshFleet(request);

    const expired = await vijay.post('/carrier/trucks', {
      number: `TN${10 + Math.floor(Math.random() * 89)}EX${1000 + Math.floor(Math.random() * 8999)}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000,
      rcExpiry: '2030-01-01', insuranceExpiry: '2030-01-01', permitExpiry: '2030-01-01', fitnessExpiry: '2030-01-01', pucExpiry: '2020-01-01',
    });
    expect(expired.status(), await expired.text()).toBe(201);
    const bad = (await expired.json()).truck as { number: string };
    await refused(vijay, `ASSIGN_TRUCK: number=${trip.number}; truck=${bad.number}; driver=${f.driver.name}`, /cannot assign|expired/i);

    const action = await prepare(vijay, `ASSIGN_TRUCK: number=${trip.number}; truck=${f.truck.number}; driver=${f.driver.name}`, 'ASSIGN_TRUCK');
    await confirmed(vijay, action);
    expect((await shipperTrip(anita, trip.id)).status).toBe('TRUCK_CONFIRMED');
  });

  test('add trip event: confirm records Reached pickup', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await readyTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const action = await prepare(divya, `ADD_TRIP_EVENT: number=${trip.number}; step=REACHED_PICKUP; location=Chakan`, 'ADD_TRIP_EVENT');
    await confirmed(divya, action);
    expect((await loadOf(divya, trip.id)).nextStep).toContain('record Loaded');
    // the same step cannot be prepared twice
    await refused(divya, `ADD_TRIP_EVENT: number=${trip.number}; step=REACHED_PICKUP`, /./);
  });

  test('mark delivered: confirm delivers the load', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await loadedTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
    const action = await prepare(divya, `MARK_DELIVERED: number=${trip.number}; goodQty=220; damagedQty=0`, 'MARK_DELIVERED');
    await confirmed(divya, action);
    expect((await shipperTrip(anita, trip.id)).status).toBe('DELIVERED');
  });

  test('respond to a claim: dispute with a note', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    await setPolicy(anita);
    const trip = await deliveredByCarrier(request, anita, await refs(anita), 2);
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${trip.id}/pod`, { lrNumber: trip.lrNumber, remarks: '2 ctn damaged' })).status()).toBe(200);
    const claim = (await (await anita.post(`/trips/${trip.id}/claims`, { kind: 'DAMAGE', qty: 2, unitValue: 1600, description: '2 cartons crushed' })).json()).claim;

    await refused(divya, `RESPOND_CLAIM: claim=${claim.number}; accept=false`, /reason|note/i); // a dispute needs a note
    const action = await prepare(divya, `RESPOND_CLAIM: claim=${claim.number}; accept=false; note=Packed per the LR`, 'RESPOND_CLAIM');
    await confirmed(divya, action);
    const mine = ((await shipperTrip(anita, trip.id)).claims as { number: string; status: string }[]).find((c) => c.number === claim.number)!;
    expect(mine.status).not.toBe('RAISED');
  });

  test('send invoice (owner): confirm sends it to the shipper', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    await setPolicy(anita);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${trip.id}/pod`, { lrNumber: trip.lrNumber })).status()).toBe(200);
    const vijay = await asUser(request, USERS.carrier);
    const action = await prepare(vijay, `SEND_INVOICE: number=${trip.number}`, 'SEND_INVOICE');
    expect((await shipperTrip(anita, trip.id)).invoice).toBeFalsy();
    await confirmed(vijay, action);
    const t = await shipperTrip(anita, trip.id);
    expect(t.status).toBe('INVOICED');
    expect(t.invoice.total).toBe(38500);
  });

  test('owner approves an invoice that accounts sent above their limit', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    await setPolicy(anita);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${trip.id}/pod`, { lrNumber: trip.lrNumber })).status()).toBe(200);
    const suresh = await asUser(request, USERS.carrierAccounts);
    const sent = await (await suresh.post(`/carrier/loads/${trip.id}/invoice`, {})).json();
    expect(sent.sent).toBe(false);

    await refused(suresh, `APPROVE_CARRIER_INVOICE: number=${trip.number}`, /only the owner/i);
    const vijay = await asUser(request, USERS.carrier);
    const action = await prepare(vijay, `APPROVE_CARRIER_INVOICE: number=${trip.number}`, 'APPROVE_CARRIER_INVOICE');
    await confirmed(vijay, action);
    expect((await shipperTrip(anita, trip.id)).status).toBe('INVOICED');
  });

  test('accounts cannot accept an offer, and nothing changes', async ({ request }) => {
    const { anita, trip } = await offered(request);
    const suresh = await asUser(request, USERS.carrierAccounts);
    await refused(suresh, `ACCEPT_OFFER: number=${trip.number}`, /only the owner or traffic manager/i);
    expect((await shipperTrip(anita, trip.id)).status).not.toBe('AWARDED');
  });

  test("carrier A cannot touch carrier B's load: not found, no card", async ({ request }) => {
    const { anita, trip } = await offered(request); // Kaveri holds the offer
    const arjun = await asUser(request, USERS.otherCarrier);
<<<<<<< HEAD
    await refused(arjun, `ACCEPT_OFFER: number=${trip.number}`, /no load .* found/i);
    await refused(arjun, `DECLINE_OFFER: number=${trip.number}`, /no load .* found/i);
=======
    await refused(arjun, `ACCEPT_OFFER: number=${trip.number}`, /no (load|shipment) .* found/i);
    await refused(arjun, `DECLINE_OFFER: number=${trip.number}`, /no (load|shipment) .* found/i);
    await refused(arjun, `ACCEPT_OFFER: number=${trip.number}`, /no shipment .* found/i);
    await refused(arjun, `DECLINE_OFFER: number=${trip.number}`, /no shipment .* found/i);
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    expect((await shipperTrip(anita, trip.id)).status).not.toBe('AWARDED');

    // A card prepared by Kaveri cannot be confirmed or cancelled by NorthStar.
    const vijay = await asUser(request, USERS.carrier);
    const action = await prepare(vijay, `ACCEPT_OFFER: number=${trip.number}`, 'ACCEPT_OFFER');
    expect((await confirm(arjun, action)).status()).toBe(404);
    expect((await arjun.post(`/assistant/actions/${action.id}/cancel`)).status()).toBe(404);
    expect((await shipperTrip(anita, trip.id)).status).not.toBe('AWARDED');
    await vijay.post(`/assistant/actions/${action.id}/cancel`);
  });

  test('a shipper cannot use carrier actions, and a carrier cannot use shipper actions', async ({ request }) => {
    const { anita, trip } = await offered(request);
    const before = (await shipperTrip(anita, trip.id)).status;
    const asShipper = await chat(anita, `ACCEPT_OFFER: number=${trip.number}`);
    expect(asShipper.action ?? null).toBeNull();
    expect((await shipperTrip(anita, trip.id)).status).toBe(before);

    const vijay = await asUser(request, USERS.carrier);
    const asCarrier = await chat(vijay, `cancel: trip=${trip.number}; reason=ORDER_CANCELLED`);
    expect(asCarrier.action ?? null).toBeNull();
    expect((await shipperTrip(anita, trip.id)).status).toBe(before);
  });
});

test.describe('Chat attachments and the POD action (API)', () => {
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  const upload = async (request: APIRequestContext, user: { email: string; password: string }, file: { name: string; mimeType: string; buffer: Buffer }) => {
    const token = await apiLogin(request, user);
    return request.post(`${API_URL}/assistant/attachments`, { headers: { Authorization: `Bearer ${token}` }, multipart: { file } });
  };

  test('the carrier owner uploads a PNG (201); a shipper is refused (403)', async ({ request }) => {
    const ok = await upload(request, USERS.carrier, { name: 'pod.png', mimeType: 'image/png', buffer: PNG });
    expect(ok.status(), await ok.text()).toBe(201);
    expect(await ok.json()).toMatchObject({ name: 'pod.png', mimeType: 'image/png', size: PNG.length });
    const no = await upload(request, USERS.shipperHead, { name: 'pod.png', mimeType: 'image/png', buffer: PNG });
    expect(no.status()).toBe(403);
  });

  test('a wrong type, a wrong signature and a file over 5 MB are refused', async ({ request }) => {
    const text = await upload(request, USERS.carrier, { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    expect(text.status()).toBe(400);
    const fake = await upload(request, USERS.carrier, { name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') });
    expect(fake.status()).toBe(400);
    const big = await upload(request, USERS.carrier, { name: 'big.png', mimeType: 'image/png', buffer: Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]) });
    expect([400, 413]).toContain(big.status());
  });

  test('upload POD with the attachment: confirm records the POD; the used file cannot be reused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    await setPolicy(anita);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const up = await upload(request, USERS.carrierTraffic, { name: 'signed-lr.png', mimeType: 'image/png', buffer: PNG });
    expect(up.status(), await up.text()).toBe(201);
    const { id } = await up.json();

    const body = await chat(divya, `UPLOAD_POD: number=${trip.number}; lrNumber=${trip.lrNumber}`, { attachmentIds: [id] });
    expect(body.action, body.reply).toMatchObject({ kind: 'UPLOAD_POD', status: 'PENDING' });
    expect((await shipperTrip(anita, trip.id)).status).toBe('DELIVERED');
    await confirmed(divya, body.action!);
    expect((await loadOf(divya, trip.id)).execution.pod).toMatchObject({ uploaded: true });
    expect((await shipperTrip(anita, trip.id)).status).toBe('POD_RECEIVED');

    const reuse = await divya.post('/assistant/messages', { message: 'hello', attachmentIds: [id] });
    expect(reuse.status()).toBe(400);
  });

  test('upload POD without any attachment: no card', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    await setPolicy(anita);
    const trip = await deliveredByCarrier(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    await refused(divya, `UPLOAD_POD: number=${trip.number}; lrNumber=${trip.lrNumber}`, /attach/i);
  });
});
