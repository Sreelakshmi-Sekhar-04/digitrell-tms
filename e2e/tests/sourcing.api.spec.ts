import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { bookMode, bookPuneMode, carrierAccepts, expireQuotes, refs, reportAt, sourcingLane, tomorrow } from './trips.helpers';

const PRIYA = { email: 'priya@sunrisefoods.test', password: 'Shipper@123' };
type Q = { id: string; carrier: string; carrierId: string; status: string; amount: number | null; isWinner: boolean; isContract: boolean; validUntil: string | null };
type Client = Awaited<ReturnType<typeof asUser>>;
const getTrip = async (c: Client, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;
const statuses = (t: { quotes: Q[] }) => Object.fromEntries(t.quotes.map((q) => [q.carrier, q.status]));
const quoteOf = (t: { quotes: Q[] }, name: string) => t.quotes.find((q) => q.carrier === name)!;
const errCode = async (res: { json(): Promise<any> }) => (await res.json()).error.code as string;
const people = async (request: Parameters<typeof asUser>[0]) => ({
  anita: await asUser(request, USERS.shipperHead),
  vijay: await asUser(request, USERS.carrier), // Kaveri
  divya: await asUser(request, USERS.carrierTraffic), // Kaveri
  arjun: await asUser(request, USERS.otherCarrier), // NorthStar
});

test.describe('CONTRACT mode', () => {
  test('one ticked carrier: only it gets a row, and its accept awards at the contract rate', async ({ request }) => {
    const { anita, vijay } = await people(request);
    const r = await refs(anita);
    const trip = await bookMode(anita, r, 'CONTRACT', { carrierIds: [r.kaveri] });
    expect(trip.sourcingMode).toBe('CONTRACT');
    expect(trip.offeredTo).toEqual([{ id: r.kaveri, name: 'Kaveri Roadlines', rate: 44500 }]);
    let t = await getTrip(anita, trip.id);
    expect(t).toMatchObject({ status: 'QUOTES_REQUESTED', sourcingMode: 'CONTRACT' });
    expect(statuses(t)).toEqual({ 'Kaveri Roadlines': 'REQUESTED' }); // unticked carriers get no row
    expect((await carrierAccepts(request, trip.number, r.deccan)).status()).toBe(409);
    expect((await vijay.post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(200);
    t = await getTrip(anita, trip.id);
    expect(t).toMatchObject({ status: 'AWARDED', carrier: 'Kaveri Roadlines', amount: 44500 });
  });

  test('one carrier only: two are refused, and only the chosen carrier can accept', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const r = await refs(anita);
    const base = { pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft MXL', materials: [{ name: 'x', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 14 };
    const before = (await (await anita.get('/trips')).json()).total;
    const two = await anita.post('/bookings', { ...base, sourcingMode: 'CONTRACT', carrierIds: [r.deccan, r.kaveri] });
    expect(two.status()).toBe(400);
    expect((await two.json()).error.fields.carrierIds).toBe('Choose one carrier: a contract enquiry goes to one carrier only.');
    expect((await (await anita.get('/trips')).json()).total).toBe(before); // nothing created
    const trip = await bookMode(anita, r, 'CONTRACT', { carrierIds: [r.northstar] });
    expect(trip.offeredTo).toHaveLength(1);
    let t = await getTrip(anita, trip.id);
    expect(statuses(t)).toEqual({ 'NorthStar Logistics': 'REQUESTED' });
    // Kaveri has a contract rate too, but was not chosen: it has no offer to accept.
    expect((await vijay.post(`/carrier/loads/${trip.id}/accept`)).status()).toBeGreaterThanOrEqual(400);
    expect((await arjun.post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(200);
    t = await getTrip(anita, trip.id);
    expect(statuses(t)).toEqual({ 'NorthStar Logistics': 'AWARDED' });
    expect(t).toMatchObject({ status: 'AWARDED', amount: 45200 });
  });

  test('the chosen carrier accepting twice at once: exactly one 200, one 409, one winner', async ({ request }) => {
    const { anita, vijay } = await people(request);
    const r = await refs(anita);
    const trip = await bookPuneMode(anita, r, 'CONTRACT', { carrierIds: [r.kaveri] });
    const res = await Promise.all([vijay.post(`/carrier/loads/${trip.id}/accept`), vijay.post(`/carrier/loads/${trip.id}/accept`)]);
    expect(res.map((x) => x.status()).sort()).toEqual([200, 409]);
    const t = await getTrip(anita, trip.id);
    expect(t.status).toBe('AWARDED');
    expect(t.quotes.filter((q: Q) => q.isWinner)).toHaveLength(1);
    expect(Object.values(statuses(t))).toEqual(['AWARDED']);
  });

  test('the chosen carrier declining closes the round at once; Broadcast now keeps it DECLINED and asks the others', async ({ request }) => {
    const { anita, vijay } = await people(request);
    const r = await refs(anita);
    const trip = await bookMode(anita, r, 'CONTRACT', { carrierIds: [r.kaveri] });
    expect((await vijay.post(`/carrier/loads/${trip.id}/decline`, { reason: 'busy' })).status()).toBe(200);
    let t = await getTrip(anita, trip.id);
    expect(statuses(t)).toEqual({ 'Kaveri Roadlines': 'DECLINED' });
    expect(t.quotesClosedAt).not.toBeNull();
    expect(t.canBroadcast).toBe(true);
    const res = await anita.post(`/trips/${trip.id}/broadcast`, { hours: 3 });
    expect(res.status(), await res.text()).toBe(200);
    t = await getTrip(anita, trip.id);
    expect(quoteOf(t, 'Kaveri Roadlines').status).toBe('DECLINED');
    expect(t.quotes.filter((q: Q) => q.status === 'REQUESTED').length).toBe((await res.json()).carriers);
  });

  test('no answer in time, then Broadcast now re-asks the EXPIRED carrier, adds new ones, one row per carrier', async ({ request }) => {
    const { anita } = await people(request);
    const r = await refs(anita);
    const trip = await bookMode(anita, r, 'CONTRACT', { carrierIds: [r.deccan] });
    expect((await getTrip(anita, trip.id)).canBroadcast).toBe(false); // still has time
    await expireQuotes(request, trip.number);
    let t = await getTrip(anita, trip.id);
    expect(statuses(t)).toEqual({ 'Deccan Freight Carriers': 'EXPIRED' });
    expect(t.canBroadcast).toBe(true);

    const res = await anita.post(`/trips/${trip.id}/broadcast`, { hours: 3 });
    expect(res.status(), await res.text()).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, notJoined: 0 });
    expect(new Date(body.quoteDeadline).getTime()).toBeGreaterThan(Date.now());
    t = await getTrip(anita, trip.id);
    expect(t.sourcingMode).toBe('BROADCAST');
    expect(quoteOf(t, 'Deccan Freight Carriers').status).toBe('REQUESTED'); // reopened
    expect(quoteOf(t, 'Sai Ganesh Transport').status).toBe('REQUESTED'); // lane carrier, new
    expect(t.quotes.filter((q: Q) => q.status === 'REQUESTED').length).toBe(body.carriers);
    const perCarrier = t.quotes.map((q: Q) => q.carrierId);
    expect(new Set(perCarrier).size).toBe(perCarrier.length); // no duplicate Quote rows for a trip and carrier
    expect(quoteOf(t, 'Deccan Freight Carriers').isContract).toBe(true);
    expect(quoteOf(t, 'Sai Ganesh Transport').isContract).toBe(false);
    expect(t.canBroadcast).toBe(false);
    expect((await anita.post(`/trips/${trip.id}/broadcast`, {})).status()).toBe(409); // round is open again
  });

  test('carrierIds must be on the contract list; a lane with no contract rate refuses CONTRACT', async ({ request }) => {
    const { anita } = await people(request);
    const r = await refs(anita);
    const base = { pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft MXL', materials: [{ name: 'x', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 5 };
    const bad = await anita.post('/bookings', { ...base, sourcingMode: 'CONTRACT', carrierIds: [r.sai] }); // Sai Ganesh has no rate
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.fields).toHaveProperty('carrierIds');
    expect((await anita.post('/bookings', { ...base, sourcingMode: 'CONTRACT', carrierIds: [] })).status()).toBe(400);

    const none = { ...base, dropAddressId: r.medchal }; // Chennai → Hyderabad: no line at all
    const before = (await (await anita.get('/trips')).json()).total;
    const res = await anita.post('/bookings', { ...none, sourcingMode: 'CONTRACT', carrierIds: [r.kaveri] });
    expect(res.status()).toBe(400);
    expect(await errCode(res)).toBe('NO_CONTRACT_RATE');
    expect((await (await anita.get('/trips')).json()).total).toBe(before);
    const q = new URLSearchParams({ pickupAddressId: r.ambattur, dropAddressId: r.medchal, truckType: '32ft MXL', pickupDate: tomorrow() });
    const info = await (await anita.get(`/bookings/lane-info?${q}`)).json();
    expect(info).toMatchObject({ ready: true, noContractRate: true, contract: { carriers: [] } });
    expect(info.message).toContain('No contract rate');
  });

  test('lane-info with a budget flags over-budget carriers and marks one carrier recommended; preview warns', async ({ request }) => {
    const { anita } = await people(request);
    const r = await refs(anita);
    const q = new URLSearchParams({ pickupAddressId: r.ambattur, dropAddressId: r.hosur, truckType: '32ft MXL', pickupDate: tomorrow(), budget: '44000' });
    const info = await (await anita.get(`/bookings/lane-info?${q}`)).json();
    expect(info).toMatchObject({ ready: true, noContractRate: false, broadcast: { count: 4, contractCount: 3, notJoined: 0 } });
    expect(info).not.toHaveProperty('carriers'); // the old field is gone
    const list = info.contract.carriers as { name: string; rate: number; overBudget: boolean; recommended: boolean; reason: string | null; rateCardLineId: string }[];
    expect(list.map((c) => [c.name, c.rate, c.overBudget])).toEqual([['Deccan Freight Carriers', 43800, false], ['Kaveri Roadlines', 44500, true], ['NorthStar Logistics', 45200, true]]);
    expect(list.filter((c) => c.recommended)).toHaveLength(1);
    expect(list.find((c) => c.recommended)!.reason).toBeTruthy();
    expect(list.every((c) => c.rateCardLineId && typeof (c as { onTimeText?: string }).onTimeText === "string")).toBe(true);

    const pv = await (await anita.post('/bookings/preview', { pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft MXL', materials: [{ name: 'x', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 5, sourcingMode: 'CONTRACT', carrierIds: [r.kaveri], budget: 44000 })).json();
    expect(pv.mode).toBe('CONTRACT');
    expect(pv.offeredTo.map((c: { name: string }) => c.name)).toEqual(['Kaveri Roadlines']);
    expect(pv.warnings).toEqual([expect.objectContaining({ code: 'OVER_BUDGET', carriers: ['Kaveri Roadlines'] })]);
    const bc = await (await anita.post('/bookings/preview', { pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft MXL', materials: [{ name: 'x', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 5, sourcingMode: 'BROADCAST' })).json();
    expect(bc).toMatchObject({ mode: 'BROADCAST', broadcastCount: 4 });
  });
});

test.describe('BROADCAST mode', () => {
  // Madurai → a fresh city, 19ft. NorthStar and Deccan are on contract; Kaveri and Sai Ganesh are lane carriers who quote.
  test('contract carriers accept at their rate, others quote; contract carrier cannot quote; re-quote updates in place', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar, r.deccan, r.sai], contract: [{ carrierId: r.northstar, rate: 19000 }, { carrierId: r.deccan, rate: 19500 }] });
    try {
      const res = await lane.book('BROADCAST', { quoteWindowHours: 4 });
      expect(res.status(), await res.text()).toBe(201);
      const trip = (await res.json()).trip;
      expect(trip).toMatchObject({ sourcingMode: 'BROADCAST', carriersInvited: 4, notJoined: 0 });
      let t = await getTrip(anita, trip.id);
      expect(Object.values(statuses(t))).toEqual(['REQUESTED', 'REQUESTED', 'REQUESTED', 'REQUESTED']);

      // Carrier views: contract carrier accepts or passes; the other quotes.
      const kav = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
      expect(kav.offer).toMatchObject({ mode: 'BROADCAST', action: 'QUOTE' });
      const nor = (await (await arjun.get(`/carrier/loads/${trip.id}`)).json()).load;
      expect(nor.offer).toMatchObject({ mode: 'BROADCAST', action: 'ACCEPT_OR_PASS', contractRate: 19000 });

      // Contract carrier quoting is refused; Accept quotes at the contract rate and does not award.
      const refused = await arjun.post(`/carrier/loads/${trip.id}/quote`, { amount: 15000 });
      expect(refused.status()).toBe(409);
      expect(await errCode(refused)).toBe('CONTRACT_RATE_ONLY');
      expect((await arjun.post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(200);
      // Non-contract carrier cannot Accept: it must quote.
      const useQuote = await vijay.post(`/carrier/loads/${trip.id}/accept`);
      expect(useQuote.status()).toBe(409);
      expect(await errCode(useQuote)).toBe('USE_QUOTE');

      const valid = new Date(Date.now() + 2 * 86400_000).toISOString();
      const q1 = await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000, includes: 'Loading and unloading', truckTypeOffered: '19ft', transitDays: 2, validUntil: valid, note: 'Truck ready tomorrow' });
      expect(q1.status(), await q1.text()).toBe(200);
      t = await getTrip(anita, trip.id);
      expect(t.status).toBe('QUOTES_REQUESTED'); // Deccan and Sai still to answer
      expect(quoteOf(t, 'Kaveri Roadlines')).toMatchObject({ status: 'QUOTED', amount: 18000, isContract: false, includes: 'Loading and unloading', truckTypeOffered: '19ft', transitDays: 2, note: 'Truck ready tomorrow' });
      expect(quoteOf(t, 'NorthStar Logistics')).toMatchObject({ status: 'QUOTED', amount: 19000, isContract: true });
      expect(t.canAward).toBe(true);
      const mine = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
      expect(mine.label).toBe('Quote sent');
      expect(mine.nextStep).toBe('Quote sent, waiting for shipper');

      // Re-quote updates the same row.
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 17500 })).status()).toBe(200);
      t = await getTrip(anita, trip.id);
      expect(t.quotes.filter((q: Q) => q.carrier === 'Kaveri Roadlines')).toHaveLength(1);
      expect(quoteOf(t, 'Kaveri Roadlines').amount).toBe(17500);
      expect(t.quotes).toHaveLength(4);

      // Validation: amount required and positive; validUntil must be in the future.
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 0 })).status()).toBe(400);
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 17000, validUntil: '2020-01-01T00:00:00Z' })).status()).toBe(400);
    } finally {
      await lane.restore();
    }
  });

  test('a quote or accept after the deadline gets 409 OFFER_CLOSED; with no prices the shipper can broadcast again', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar], contract: [{ carrierId: r.northstar, rate: 19000 }] });
    try {
      const trip = (await (await lane.book('BROADCAST')).json()).trip;
      await expireQuotes(request, trip.number);
      for (const res of [await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000 }), await arjun.post(`/carrier/loads/${trip.id}/accept`), await arjun.post(`/carrier/loads/${trip.id}/decline`, {})]) {
        expect(res.status()).toBe(409);
        expect(await errCode(res)).toBe('OFFER_CLOSED');
      }
      const t = await getTrip(anita, trip.id);
      expect(t).toMatchObject({ status: 'QUOTES_REQUESTED', canBroadcast: true, canAward: false });
      expect(Object.values(statuses(t))).toEqual(['EXPIRED', 'EXPIRED']);
      const again = await anita.post(`/trips/${trip.id}/broadcast`, {});
      expect(again.status(), await again.text()).toBe(200);
      expect((await again.json()).carriers).toBe(2);
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000 })).status()).toBe(200);
    } finally {
      await lane.restore();
    }
  });

  test('award: the chosen quote wins, other QUOTED rows become LOST, the rest WITHDRAWN; awarding again is 409', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const meera = await asUser(request, USERS.otherShipper);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar, r.deccan], contract: [{ carrierId: r.northstar, rate: 19000 }] });
    try {
      const trip = (await (await lane.book('BROADCAST')).json()).trip;
      await arjun.post(`/carrier/loads/${trip.id}/accept`);
      await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18200 });
      let t = await getTrip(anita, trip.id);
      const kav = quoteOf(t, 'Kaveri Roadlines');
      const nor = quoteOf(t, 'NorthStar Logistics');
      expect((await meera.post(`/trips/${trip.id}/award`, { quoteId: kav.id })).status()).toBe(404);
      const ok = await anita.post(`/trips/${trip.id}/award`, { quoteId: nor.id, reason: 'Contract carrier, better record' });
      expect(ok.status(), await ok.text()).toBe(200);
      expect(await ok.json()).toMatchObject({ ok: true, pending: false, carrier: 'NorthStar Logistics', amount: 19000 }); // Anita's limit (₹2,00,000) covers it
      t = await getTrip(anita, trip.id);
      expect(t).toMatchObject({ status: 'AWARDED', carrier: 'NorthStar Logistics', amount: 19000 });
      expect(statuses(t)).toEqual({ 'NorthStar Logistics': 'AWARDED', 'Kaveri Roadlines': 'LOST', 'Deccan Freight Carriers': 'WITHDRAWN' });
      const lost = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
      expect(lost.label).toBe('Not selected');
      const again = await anita.post(`/trips/${trip.id}/award`, { quoteId: kav.id });
      expect(again.status()).toBe(409);
      expect(await errCode(again)).toBe('OFFER_CLOSED');
    } finally {
      await lane.restore();
    }
  });

  test('counter offer: only a carrier without a contract rate may send one; shipper sees it; a quote replaces it; award uses it', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar, r.deccan], contract: [{ carrierId: r.northstar, rate: 19000 }] });
    try {
      const trip = (await (await lane.book('BROADCAST')).json()).trip;
      const counter = (body: Record<string, unknown>, who: Client = vijay) => who.post(`/carrier/loads/${trip.id}/counter`, body);

      // Freight and reason are required; extra charges must be an amount.
      const bad = await counter({ freight: '', reason: '', additionalCharges: 'lots' });
      expect(bad.status()).toBe(400);
      expect(Object.keys((await bad.json()).error.fields).sort()).toEqual(['additionalCharges', 'freight', 'reason']);
      // A contract carrier only accepts or passes.
      expect(await errCode(await counter({ freight: 20000, reason: 'Diesel up' }, arjun))).toBe('CONTRACT_RATE_ONLY');

      const ok = await counter({ freight: 20000, additionalCharges: 1500, reason: 'Ghat section', remarks: 'Loading at Hosur extra' });
      expect(ok.status(), await ok.text()).toBe(200);
      const mine = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
      expect(mine.offer).toMatchObject({ action: 'QUOTE', myQuote: { amount: 21500, note: 'Loading at Hosur extra', counter: { freight: 20000, additionalCharges: 1500, reason: 'Ghat section' } } });
      let kav = quoteOf(await getTrip(anita, trip.id), 'Kaveri Roadlines');
      expect(kav).toMatchObject({ status: 'QUOTED', amount: 21500, counter: { freight: 20000, additionalCharges: 1500, reason: 'Ghat section' } });

      // A plain quote afterwards replaces the counter offer.
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 19500 })).status()).toBe(200);
      kav = quoteOf(await getTrip(anita, trip.id), 'Kaveri Roadlines');
      expect(kav).toMatchObject({ amount: 19500, counter: null });

      // Counter again, then the shipper awards it at the counter price.
      expect((await counter({ freight: 19800, reason: 'Toll increase' })).status()).toBe(200);
      kav = quoteOf(await getTrip(anita, trip.id), 'Kaveri Roadlines');
      expect(kav).toMatchObject({ amount: 19800, counter: { freight: 19800, additionalCharges: null, reason: 'Toll increase' } });
      const award = await anita.post(`/trips/${trip.id}/award`, { quoteId: kav.id });
      expect(award.status(), await award.text()).toBe(200);
      expect(await getTrip(anita, trip.id)).toMatchObject({ status: 'AWARDED', carrier: 'Kaveri Roadlines', amount: 19800 });
      expect((await counter({ freight: 21000, reason: 'Too late' })).status()).toBe(409);
    } finally {
      await lane.restore();
    }
  });

  test('award refuses a lapsed quote with 409 QUOTE_LAPSED', async ({ request }) => {
    const { anita, vijay } = await people(request);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.deccan] });
    try {
      const trip = (await (await lane.book('BROADCAST')).json()).trip;
      const until = Date.now() + 3000;
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000, validUntil: new Date(until).toISOString() })).status()).toBe(200);
      const t = await getTrip(anita, trip.id);
      await expect.poll(() => Date.now() > until, { timeout: 10_000 }).toBe(true);
      const res = await anita.post(`/trips/${trip.id}/award`, { quoteId: quoteOf(t, 'Kaveri Roadlines').id });
      expect(res.status()).toBe(409);
      expect(await errCode(res)).toBe('QUOTE_LAPSED');
    } finally {
      await lane.restore();
    }
  });

  test('AUTO_LOWEST lane: with a budget the lowest quote within it is awarded on close; without one nothing is', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const r = await refs(anita);
    // Seeded Pune → Hyderabad is AUTO_LOWEST; Kaveri ₹38,500 and NorthStar ₹39,000 both on contract.
    const withBudget = await bookPuneMode(anita, r, 'BROADCAST', { budget: 38800 });
    expect(await arjun.post(`/carrier/loads/${withBudget.id}/accept`).then((x) => x.status())).toBe(200); // 39,000: over budget
    expect(await vijay.post(`/carrier/loads/${withBudget.id}/accept`).then((x) => x.status())).toBe(200); // 38,500: round closes
    let t = await getTrip(anita, withBudget.id);
    expect(t).toMatchObject({ status: 'AWARDED', carrier: 'Kaveri Roadlines', amount: 38500, budget: 38800 });
    expect(statuses(t)).toEqual({ 'Kaveri Roadlines': 'AWARDED', 'NorthStar Logistics': 'LOST' });

    const noBudget = await bookPuneMode(anita, r, 'BROADCAST');
    await arjun.post(`/carrier/loads/${noBudget.id}/accept`);
    await vijay.post(`/carrier/loads/${noBudget.id}/accept`);
    t = await getTrip(anita, noBudget.id);
    expect(t.status).toBe('QUOTES_RECEIVED');
    expect(t.carrier ?? null).toBeNull();
    expect(Object.values(statuses(t))).toEqual(['QUOTED', 'QUOTED']);
    expect(t).toMatchObject({ canAward: true, canBroadcast: false });
  });

  test('above the awarder limit: the award waits for approval (AWARD_PENDING), then the approver awards it', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const priya = await asUser(request, PRIYA); // approver, limit ₹40,000
    const karthik = await asUser(request, USERS.shipperExec); // booking executive, no limit
    const r = await refs(anita);
    const trip = await bookMode(anita, r, 'BROADCAST');
    await vijay.post(`/carrier/loads/${trip.id}/accept`); // Kaveri contract ₹44,500
    await arjun.post(`/carrier/loads/${trip.id}/accept`); // NorthStar contract ₹45,200
    let t = await getTrip(anita, trip.id);
    const kav = quoteOf(t, 'Kaveri Roadlines');
    const nor = quoteOf(t, 'NorthStar Logistics');
    expect(t.awardPending).toBeNull();

    const req = await priya.post(`/trips/${trip.id}/award`, { quoteId: kav.id, reason: 'Best on-time record' });
    expect(req.status(), await req.text()).toBe(200);
    const body = await req.json();
    expect(body).toMatchObject({ ok: true, pending: true });
    expect(body.approvalId).toBeTruthy();
    t = await getTrip(anita, trip.id);
    expect(t.status).not.toBe('AWARDED'); // the trip stays open
    expect(t.awardPending).toMatchObject({ approvalId: body.approvalId, quoteId: kav.id, carrier: 'Kaveri Roadlines', amount: 44500 });
    expect((await (await anita.get('/approvals')).json()).approvals.some((a: { id: string }) => a.id === body.approvalId)).toBe(true);

    // A second attempt, by anyone, while one waits.
    for (const who of [anita, priya]) {
      const again = await who.post(`/trips/${trip.id}/award`, { quoteId: nor.id });
      expect(again.status()).toBe(409);
      expect(await errCode(again)).toBe('AWARD_PENDING');
    }
    // Only someone whose limit covers the amount can approve.
    expect((await karthik.post(`/approvals/${body.approvalId}/approve`)).status()).toBe(403);
    expect((await priya.post(`/approvals/${body.approvalId}/approve`)).status()).toBe(403);
    expect((await getTrip(anita, trip.id)).status).not.toBe('AWARDED');

    const ok = await anita.post(`/approvals/${body.approvalId}/approve`);
    expect(ok.status(), await ok.text()).toBe(200);
    t = await getTrip(anita, trip.id);
    expect(t).toMatchObject({ status: 'AWARDED', carrier: 'Kaveri Roadlines', amount: 44500, awardPending: null });
    expect(statuses(t)).toMatchObject({ 'Kaveri Roadlines': 'AWARDED', 'NorthStar Logistics': 'LOST', 'Deccan Freight Carriers': 'WITHDRAWN', 'Sai Ganesh Transport': 'WITHDRAWN' });
    expect((await anita.post(`/approvals/${body.approvalId}/approve`)).status()).toBe(409); // already decided
  });

  test('a user with no limit always needs approval; a rejected award leaves the trip open for another quote', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const karthik = await asUser(request, USERS.shipperExec);
    const r = await refs(anita);
    const trip = await bookMode(anita, r, 'BROADCAST');
    await vijay.post(`/carrier/loads/${trip.id}/accept`);
    await arjun.post(`/carrier/loads/${trip.id}/accept`);
    let t = await getTrip(anita, trip.id);
    const req = await karthik.post(`/trips/${trip.id}/award`, { quoteId: quoteOf(t, 'NorthStar Logistics').id });
    expect(await req.json()).toMatchObject({ ok: true, pending: true });
    const { approvalId } = await (await getTrip(anita, trip.id)).awardPending;
    expect((await anita.post(`/approvals/${approvalId}/reject`, {})).status()).toBe(400); // a reason is required
    expect((await anita.post(`/approvals/${approvalId}/reject`, { reason: 'Too dear; take Kaveri' })).status()).toBe(200);
    t = await getTrip(anita, trip.id);
    expect(t.awardPending).toBeNull();
    expect(t.status).not.toBe('AWARDED');
    expect(statuses(t)).toMatchObject({ 'Kaveri Roadlines': 'QUOTED', 'NorthStar Logistics': 'QUOTED' });

    const next = await anita.post(`/trips/${trip.id}/award`, { quoteId: quoteOf(t, 'Kaveri Roadlines').id });
    expect(await next.json()).toMatchObject({ ok: true, pending: false, carrier: 'Kaveri Roadlines', amount: 44500 });
    expect((await getTrip(anita, trip.id)).status).toBe('AWARDED');
  });

  test('approving a quote whose round has moved on is 409 and closes the approval', async ({ request }) => {
    const { anita, vijay } = await people(request);
    const karthik = await asUser(request, USERS.shipperExec);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.deccan] });
    try {
      const trip = (await (await lane.book('BROADCAST')).json()).trip;
      const until = Date.now() + 4000;
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000, validUntil: new Date(until).toISOString() })).status()).toBe(200);
      let t = await getTrip(anita, trip.id);
      const req = await (await karthik.post(`/trips/${trip.id}/award`, { quoteId: quoteOf(t, 'Kaveri Roadlines').id })).json();
      expect(req.pending).toBe(true);
      await expect.poll(() => Date.now() > until, { timeout: 10_000 }).toBe(true); // the quote lapses while the approval waits
      const res = await anita.post(`/approvals/${req.approvalId}/approve`);
      expect(res.status()).toBe(409);
      expect(await errCode(res)).toBe('QUOTE_LAPSED');
      t = await getTrip(anita, trip.id);
      expect(t.status).not.toBe('AWARDED');
      expect(t.awardPending).toBeNull(); // the approval was closed, not left hanging
      expect((await anita.post(`/approvals/${req.approvalId}/approve`)).status()).toBe(409);
    } finally {
      await lane.restore();
    }
  });

  test('Kochi and Cochin are the same city when matching rates and lanes', async ({ request }) => {
    const { anita } = await people(request);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { origin: 'Kochi', pickupCity: 'Cochin', laneCarriers: [r.deccan, r.sai], contract: [{ carrierId: r.deccan, rate: 21000 }] });
    try {
      const info = await (await anita.get(`/bookings/lane-info?${lane.query()}`)).json();
      expect(info.contract.carriers.map((c: { name: string }) => c.name)).toEqual(['Deccan Freight Carriers']);
      expect(info.broadcast).toMatchObject({ count: 2, contractCount: 1 }); // Deccan (contract) + Sai Ganesh (lane)
      expect(info.lane).toMatchObject({ id: lane.lane.id });
      expect((await lane.book('CONTRACT', { carrierIds: [r.deccan] })).status()).toBe(201);
    } finally {
      await lane.restore();
    }
  });

  test('a carrier added by the shipper (INVITED) is asked like any other; notJoined stays 0 until a join step exists', async ({ request }) => {
    const { anita } = await people(request);
    const r = await refs(anita);
    const invited = (await (await anita.post('/carriers', { name: `Invited Co ${Math.random().toString(36).slice(2, 6)}`, phone: `9${Math.floor(100000000 + Math.random() * 899999999)}` })).json()).carrier;
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, invited.id], contract: [] });
    try {
      const info = await (await anita.get(`/bookings/lane-info?${lane.query()}`)).json();
      expect(info.broadcast).toMatchObject({ count: 2, contractCount: 0, notJoined: 0 });
      const res = await lane.book('BROADCAST');
      const trip = (await res.json()).trip;
      expect(trip).toMatchObject({ carriersInvited: 2, notJoined: 0 });
      const t = await getTrip(anita, trip.id);
      expect(t.quotes.map((q: Q) => q.carrier).sort()).toEqual([invited.name, 'Kaveri Roadlines'].sort());
    } finally {
      await lane.restore();
    }
  });
});

test.describe('Sourcing modes: visibility and blocked actions', () => {
  test('shipper sees budget; carriers never see budget, other carriers, their amounts, scores or over-budget flags', async ({ request }) => {
    const { anita, vijay, arjun } = await people(request);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar, r.deccan], contract: [{ carrierId: r.northstar, rate: 19000 }, { carrierId: r.deccan, rate: 19750 }] });
    try {
      const trip = (await (await lane.book('BROADCAST', { budget: 18500 })).json()).trip;
      await arjun.post(`/carrier/loads/${trip.id}/accept`);
      await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18123 });
      const t = await getTrip(anita, trip.id);
      expect(t.budget).toBe(18500);
      expect(quoteOf(t, 'NorthStar Logistics')).toMatchObject({ overBudget: true });
      expect(quoteOf(t, 'Kaveri Roadlines')).toMatchObject({ overBudget: false });

      const seen = [
        JSON.stringify((await (await vijay.get(`/carrier/loads/${trip.id}`)).json())),
        JSON.stringify((await (await vijay.get('/carrier/loads')).json()).loads.filter((l: { id: string }) => l.id === trip.id)),
      ];
      for (const body of seen) {
        expect(body).toContain('18123');
        expect(body).not.toMatch(/budget|overBudget|score|recommend|onTimePct|acceptPct/i);
        expect(body).not.toMatch(/NorthStar|Deccan|19,?000|19,?750|18,?500/);
      }
      const north = JSON.stringify((await (await arjun.get(`/carrier/loads/${trip.id}`)).json()));
      expect(north).not.toMatch(/Kaveri|Deccan|18,?123|19,?750|budget|overBudget|score/i);
    } finally {
      await lane.restore();
    }
    // CONTRACT with a budget: stored for the shipper, absent for the carrier.
    const c = await bookMode(anita, r, 'CONTRACT', { carrierIds: [r.kaveri], budget: 45000 });
    expect((await getTrip(anita, c.id)).budget).toBe(45000);
    expect(JSON.stringify(await (await vijay.get(`/carrier/loads/${c.id}`)).json())).not.toMatch(/budget|45,?000/i);
  });

  test('Send again and changing the pickup date on a CONTRACT or BROADCAST trip are 409', async ({ request }) => {
    const { anita } = await people(request);
    const r = await refs(anita);
    const trips = [await bookMode(anita, r, 'CONTRACT', { carrierIds: [r.deccan] }), await bookMode(anita, r, 'BROADCAST')];
    const later = new Date(Date.parse(tomorrow()) + 86400_000).toISOString().slice(0, 10);
    for (const trip of trips) {
      expect((await getTrip(anita, trip.id)).dateLocked).toBe(true);
      expect((await anita.post(`/trips/${trip.id}/send-again`)).status()).toBe(409);
      expect((await anita.patch(`/trips/${trip.id}`, { pickupDate: later })).status()).toBe(409);
    }
  });

  test('a carrier the shipper deactivated can no longer accept, pass or quote (409 "no longer works with you")', async ({ request }) => {
    const { anita, vijay } = await people(request);
    const r = await refs(anita);
    const trip = await bookPuneMode(anita, r, 'CONTRACT', { carrierIds: [r.kaveri] });
    const lanes = (await (await anita.get('/lanes')).json()).lanes as { id: string; carriers: { id: string }[] }[];
    const onKaveri = lanes.filter((l) => l.carriers.some((c) => c.id === r.kaveri));
    try {
      for (const l of onKaveri) expect((await anita.patch(`/lanes/${l.id}`, { carrierIds: l.carriers.map((c) => c.id).filter((id) => id !== r.kaveri) })).status()).toBe(200);
      expect((await anita.patch(`/carriers/${r.kaveri}`, { isActive: false })).status()).toBe(200);
      for (const res of [await vijay.post(`/carrier/loads/${trip.id}/accept`), await vijay.post(`/carrier/loads/${trip.id}/decline`, {}), await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 1000 })]) {
        expect(res.status()).toBe(409);
        const e = (await res.json()).error;
        expect(e.code).toBe('OFFER_CLOSED');
      }
      for (const res of [await vijay.post(`/carrier/loads/${trip.id}/accept`), await vijay.post(`/carrier/loads/${trip.id}/decline`, {})])
        expect((await res.json()).error.message).toContain('This shipper no longer works with you');
    } finally {
      await anita.patch(`/carriers/${r.kaveri}`, { isActive: true });
      for (const l of onKaveri) await anita.patch(`/lanes/${l.id}`, { carrierIds: l.carriers.map((c) => c.id) });
    }
  });
});
