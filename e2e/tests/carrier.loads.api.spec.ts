import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { execFileSync } from 'child_process';
import path from 'path';
import { testDatabaseUrl } from '../test-env';
import { awardedTrip, bookPune, carrierAccepts, carrierPasses, expireQuotes, integration, refs, shipperHead } from './trips.helpers';

const backend = path.join(__dirname, '..', '..', 'backend');
/** Runs a few lines against the test database with the Prisma client. */
const db = (code: string) =>
  execFileSync(process.execPath, ['-e', `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())`], {
    cwd: backend,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString();

type Client = Awaited<ReturnType<typeof asUser>>;

/** A fresh Pune → Hyderabad booking by Sunrise Foods: Kaveri is offered first at its contract rate of ₹38,500, NorthStar waits at ₹39,000. */
async function newOffer(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const r = await refs(anita);
  const trip = await bookPune(anita, r);
  return { anita, r, trip };
}
const detail = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load;

test.describe('Carrier loads API: offers', () => {
  test('a new booking reaches the lowest-rate carrier as an offer at its fixed contract rate', async ({ request }) => {
    const { trip } = await newOffer(request);
    const vijay = await asUser(request, USERS.carrier);
    const { loads, counts } = await (await vijay.get('/carrier/loads?group=action')).json();
    const row = loads.find((l: { id: string }) => l.id === trip.id);
    expect(row).toMatchObject({ number: trip.number, shipper: 'Sunrise Foods Pvt Ltd', origin: 'Pune', destination: 'Hyderabad', panel: 'offer', label: 'New offer', group: 'action', amount: 38500 });
    expect(row.nextStep).toMatch(/^Accept or pass by /);
    expect(row.respondBy).toBeTruthy();
    expect(row).not.toHaveProperty('quoteDeadline');
    expect(counts.action).toBeGreaterThanOrEqual(1);
    const d = await detail(vijay, trip.id);
    expect(d.offer).toMatchObject({ amount: 38500 });
    expect(Array.isArray(d.offer.freeTrucks)).toBe(true);
    expect(d.offer.respondBy).toBeTruthy();
    expect(d.activity.map((a: { text: string }) => a.text)).toContain('Quote request received at ₹38,500');
  });

  test("never shows the shipper's other carriers, their rates or any budget", async ({ request }) => {
    const { trip } = await newOffer(request);
    const vijay = await asUser(request, USERS.carrier);
    const body = await (await vijay.get(`/carrier/loads/${trip.id}`)).text();
    expect(body).not.toContain('39000'); // NorthStar's contract rate
    expect(body).not.toContain('NorthStar');
    expect(body).not.toMatch(/budget|score|recommend/i);
    expect(await (await vijay.get('/carrier/loads')).text()).not.toContain('39000');
  });

  test('carrier responses never carry the shipper-only keys history, capacity or monthlyShipmentLimit', async ({ request }) => {
    const { trip } = await newOffer(request);
    const vijay = await asUser(request, USERS.carrier);
    const divya = await asUser(request, USERS.carrierTraffic);
    const keys = (v: unknown): string[] =>
      Array.isArray(v) ? v.flatMap(keys) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : [];
    const FORBIDDEN = ['history', 'capacity', 'monthlyShipmentLimit'];
    const clean = async (label: string, res: { status(): number; text(): Promise<string>; json(): Promise<unknown> }) => {
      expect(res.status(), `${label}: ${await res.text()}`).toBeLessThan(400);
      const found = keys(await res.json()).filter((k) => FORBIDDEN.includes(k));
      expect(found, `${label} leaks ${found.join(', ')}`).toEqual([]);
    };
    await clean('loads list', await vijay.get('/carrier/loads'));
    await clean('loads list (action)', await vijay.get('/carrier/loads?group=action'));
    await clean('load detail (offer)', await vijay.get(`/carrier/loads/${trip.id}`));
    // The carrier's own assistant: a prepared card for the offer, then the answer.
    await clean('assistant card', await divya.post('/assistant/guide/action', { kind: 'ACCEPT_OFFER', args: { number: trip.number }, said: 'Accept' }));
    await clean('accept response', await divya.post(`/carrier/loads/${trip.id}/accept`));
    await clean('load detail (won)', await divya.get(`/carrier/loads/${trip.id}`));
  });

  test('accept awards the load at the fixed rate; the amount in a body is ignored; a second answer is 409', async ({ request }) => {
    const { anita, trip } = await newOffer(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const res = await divya.post(`/carrier/loads/${trip.id}/accept`, { amount: 1000 });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const d = await detail(divya, trip.id);
    expect(d).toMatchObject({ panel: 'won', label: 'Won', amount: 38500, group: 'action', nextStep: 'Assign truck and driver' });
    expect(d.activity.map((a: { text: string }) => a.text)).toContain('Awarded to you at ₹38,500');
    const shipperView = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(shipperView).toMatchObject({ status: 'AWARDED', amount: 38500 });
    for (const again of [divya.post(`/carrier/loads/${trip.id}/accept`), divya.post(`/carrier/loads/${trip.id}/decline`, {})]) {
      const x = await again;
      expect(x.status()).toBe(409);
      expect((await x.json()).error.code).toBe('OFFER_CLOSED');
    }
    // A carrier cannot reprice a contract offer: the quote endpoint refuses a one-by-one trip, and an awarded one is closed.
    const quote = await divya.post(`/carrier/loads/${trip.id}/quote`, { amount: 1000 });
    expect(quote.status()).toBe(409);
    expect((await quote.json()).error.code).toBe('OFFER_CLOSED');
    expect(((await anita.get(`/trips/${trip.id}`).then((x) => x.json())).trip).amount).toBe(38500);
  });

  test('a carrier in line sees the load only after the earlier ones pass, and never once it is awarded elsewhere', async ({ request }) => {
    const { trip } = await newOffer(request);
    const vijay = await asUser(request, USERS.carrier);
    const arjun = await asUser(request, USERS.otherCarrier);
    expect((await arjun.get(`/carrier/loads/${trip.id}`)).status()).toBe(404);
    await vijay.post(`/carrier/loads/${trip.id}/decline`, { reason: 'No truck' });
    expect(await detail(arjun, trip.id)).toMatchObject({ panel: 'offer', amount: 39000 });
    expect((await arjun.post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(200);
    expect(await detail(arjun, trip.id)).toMatchObject({ panel: 'won', amount: 39000 });
    expect(await detail(vijay, trip.id)).toMatchObject({ label: 'You passed', group: 'closed' });
  });

  test('pass: optional reason, the next carrier is offered; accounts cannot answer; an expired offer closes', async ({ request }) => {
    const { trip } = await newOffer(request);
    const suresh = await asUser(request, USERS.carrierAccounts);
    expect((await suresh.post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(403);
    expect((await suresh.post(`/carrier/loads/${trip.id}/decline`, {})).status()).toBe(403);
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${trip.id}/pass`, { reason: 'No truck free' })).status()).toBe(200);
    expect(await detail(divya, trip.id)).toMatchObject({ label: 'You passed', group: 'closed' });
    const arjun = await asUser(request, USERS.otherCarrier);
    expect(await detail(arjun, trip.id)).toMatchObject({ panel: 'offer', label: 'New offer' });

    const second = await newOffer(request);
    await expireQuotes(request, second.trip.number);
    expect(await detail(divya, second.trip.id)).toMatchObject({ label: 'Offer expired', group: 'closed' });
    expect((await divya.post(`/carrier/loads/${second.trip.id}/accept`)).status()).toBe(409);
  });

  test("a carrier never sees another carrier's answer on the same load", async ({ request }) => {
    const { trip, r } = await newOffer(request);
    const vijay = await asUser(request, USERS.carrier);
    const arjun = await asUser(request, USERS.otherCarrier);
    expect((await arjun.get(`/carrier/loads/${trip.id}`)).status()).toBe(404); // queued: invisible
    await vijay.post(`/carrier/loads/${trip.id}/decline`, { reason: 'Secret reason XYZ' });
    const theirs = await (await arjun.get(`/carrier/loads/${trip.id}`)).text();
    expect(theirs).not.toContain('Kaveri');
    expect(theirs).not.toContain('38500');
    expect(theirs).not.toContain('Secret reason XYZ');
    expect((await carrierAccepts(request, trip.number, r.northstar)).status()).toBe(200);
    expect((await vijay.get('/carrier/loads/not-a-real-id')).status()).toBe(404);
  });
});

test.describe('Carrier loads API: won and Home', () => {
  test('a won load shows as Won, then Ready for pickup with truck and LR', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const trip = await awardedTrip(request, anita, r, { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    expect(await detail(vijay, trip.id)).toMatchObject({ panel: 'won', label: 'Won', group: 'action', amount: 38500, nextStep: 'Assign truck and driver' });
    await integration.truck(request, trip.number);
    const d = await detail(vijay, trip.id);
    expect(d).toMatchObject({ panel: 'ready', group: 'transit', execution: { truckNumber: 'TN 10 AZ 2210', driverName: 'Murugan V' } });
    expect(d.execution.documents.map((x: { kind: string }) => x.kind)).toEqual(['LR']); // e-way bills are no longer documents
    expect(d.execution.lr.ewayBills).toHaveLength(1); // the stand-in's typed number, recorded as MANUAL
    expect(d.activity.map((a: { text: string }) => a.text)).toContain('Awarded to you at ₹38,500');
  });

  test('a load that went to the next carrier shows You passed with no winner details', async ({ request }) => {
    const { anita, r, trip } = await newOffer(request);
    await carrierPasses(request, trip.number, r.kaveri);
    await carrierAccepts(request, trip.number, r.northstar);
    const vijay = await asUser(request, USERS.carrier);
    const body = await (await vijay.get(`/carrier/loads/${trip.id}`)).text();
    expect(JSON.parse(body).load).toMatchObject({ label: 'You passed', group: 'closed', execution: null });
    expect(body).not.toContain('NorthStar');
    expect(body).not.toContain('39000');
  });

  test('Home: stats, open offers, active loads and the new request as a Needs-your-action item', async ({ request }) => {
    const { trip } = await newOffer(request);
    const vijay = await asUser(request, USERS.carrier);
    const home = await (await vijay.get('/carrier/home')).json();
    expect(home.stats.openRequests.count).toBeGreaterThanOrEqual(1);
    expect(home.stats.activeShipments.count).toBeGreaterThanOrEqual(0);
    expect(home.stats.activeShipments.onTime).toBeLessThanOrEqual(home.stats.activeShipments.count);
    expect(home.stats.unbilled).toMatchObject({ amount: expect.any(Number), trips: expect.any(Number) });
    expect(home).not.toHaveProperty('approvals');
    expect(home.actionsCount).toBeGreaterThanOrEqual(1);
    expect(home.actionsCount).toBeGreaterThanOrEqual(home.actions.length);
    expect(home.active.some((l: { id: string }) => l.id === trip.id)).toBe(true);
    // The list is capped; when it is complete the new request must be in it.
    if (home.actionsCount === home.actions.length) {
      const quote = home.actions.find((a: { id: string }) => a.id === `quote-${trip.id}`);
      expect(quote).toMatchObject({ kind: 'QUOTE_REQUEST', ref: trip.number, cta: 'Quote', href: `/carrier/shipments/${trip.id}`, approvalId: null });
      expect(quote.title).toContain('Pune → Hyderabad');
      expect(quote.detail).toMatch(/^closes /);
      expect(quote.dueAt).toBeTruthy();
    }
    // Urgent first, then high, then normal.
    const rank: Record<string, number> = { urgent: 0, high: 1, normal: 2 };
    const ranks: number[] = home.actions.map((a: { priority: string }) => rank[a.priority]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    // Carrier visibility: no shipper budget, no other carrier's quote.
    expect(JSON.stringify(home.actions)).not.toMatch(/budget|NorthStar|39000/i);
  });

  test('Home actions follow the role: no approvals for traffic, only billing rows for accounts', async ({ request }) => {
    await newOffer(request);
    const divya = await asUser(request, USERS.carrierTraffic);
    const suresh = await asUser(request, USERS.carrierAccounts);
    type Row = { kind: string; approvalId: string | null };
    const traffic: Row[] = (await (await divya.get('/carrier/home')).json()).actions;
    const accounts: Row[] = (await (await suresh.get('/carrier/home')).json()).actions;
    expect(traffic.some((a) => a.approvalId || a.kind === 'INVOICE' || a.kind === 'CREATE_INVOICE')).toBe(false);
    expect(accounts.some((a) => ['QUOTE_REQUEST', 'ASSIGN_TRUCK', 'UPLOAD_POD', 'CLAIM_RESPONSE', 'INVOICE'].includes(a.kind))).toBe(false);
  });

  test('Home: pickup missed shows only for a trip with truck and driver; a no-truck trip stays an ASSIGN_TRUCK action', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const withTruck = await awardedTrip(request, anita, r, { pune: true });
    await integration.truck(request, withTruck.number);
    const noTruck = await awardedTrip(request, anita, r, { pune: true });
    // The pickup time of both passed an hour ago (the API refuses a past time, so set it in the test database).
    db(`await p.trip.updateMany({ where: { number: { in: ['${withTruck.number}', '${noTruck.number}'] } }, data: { reportingAt: new Date(Date.now() - 3600000) } });`);

    const vijay = await asUser(request, USERS.carrier);
    const home = await (await vijay.get('/carrier/home')).json();
    type Row = { id: string; pickupMissed: boolean; noTracking: boolean };
    const missed = home.activeTrips.find((t: Row) => t.id === withTruck.id);
    expect(missed).toMatchObject({ pickupMissed: true, noTracking: false });
    expect(home.activeStats.pickupMissed).toBeGreaterThanOrEqual(1);
    const none = home.activeTrips.find((t: Row) => t.id === noTruck.id);
    expect(none?.pickupMissed ?? false).toBe(false);
    const kinds = (id: string) => home.actions.filter((a: { id: string }) => a.id.endsWith(id)).map((a: { kind: string }) => a.kind);
    if (home.actionsCount === home.actions.length) {
      expect(kinds(noTruck.id)).toEqual(['ASSIGN_TRUCK']);
      expect(kinds(withTruck.id)).toEqual([]);
    }
    const ids: string[] = home.actions.map((a: { id: string }) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(JSON.stringify(home)).not.toMatch(/budget|NorthStar|39000/i);
  });

  test('shippers cannot use carrier load routes', async ({ request }) => {
    const anita = await shipperHead(request);
    for (const p of ['/carrier/loads', '/carrier/home', '/carrier/approvals']) expect((await anita.get(p)).status(), p).toBe(403);
  });
});
