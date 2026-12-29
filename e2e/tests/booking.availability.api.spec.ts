import { execFileSync } from 'child_process';
import path from 'path';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { testDatabaseUrl } from '../test-env';
import { LOC, USERS, asUser, uniq } from './helpers';
import { awardedTrip, carrierAccepts, refs, shipperHead, book, PUNE } from './trips.helpers';

/** Runs a few lines against the test database with the Prisma client (for data no API can make). */
const db = (code: string) =>
  execFileSync(process.execPath, ['-e', `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())`], {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString();

type Client = Awaited<ReturnType<typeof asUser>>;

const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const letters = () => Array.from({ length: 7 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const mobile = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const truckNo = () => `TN${String(10 + Math.floor(Math.random() * 89))}ZY${String(1000 + Math.floor(Math.random() * 8999))}`;
const docs = (insurance = 300) => ({ rcExpiry: day(900), insuranceExpiry: day(insurance), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) });
const licence = () => `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`;

const qs = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined) as [string, string][]).toString();
const avail = async (c: Client, o: Record<string, string | undefined>, status = 200) => {
  const res = await c.get(`/bookings/route-availability?${qs(o)}`);
  expect(res.status(), await res.text()).toBe(status);
  return res.json();
};
type Row = { id: string; name: string; selected: boolean; onContract: boolean; onLane: boolean; fleet: string; freeCount: number | null; trucks: { truckType: string; capacity: string | null; rate: number | null; fleet: string; freeCount: number | null; matches: boolean }[] };
const row = (list: Row[], id: string) => list.find((c) => c.id === id)!;

/** Own data on a route nobody else uses, so the counts do not depend on other specs. */
async function ownRoute(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const o = cap(letters());
  const d = cap(letters());
  const addr = async (name: string, city: string, kind: string) =>
    (await (await anita.post('/addresses', { ...LOC, name: `${name} ${uniq()}`, city, line1: 'Test road', kind })).json()).address as { id: string; name: string; city: string };
  const pickup = await addr('Avail pickup', o, 'PICKUP');
  const drop = await addr('Avail drop', d, 'DROP');
  const other = cap(letters());
  const otherDrop = await addr('Avail other drop', other, 'DROP');
  const carrier = async (label: string) =>
    (await (await anita.post('/carriers', { name: `${label} ${uniq()}`, phone: mobile() })).json()).carrier as { id: string; name: string };
  const card = async (carrierId: string, over: Record<string, unknown>, lines: Record<string, unknown>[]) => {
    const res = await anita.put(`/rate-cards/${carrierId}`, { lines, ...over });
    expect([200, 201], await res.text()).toContain(res.status());
  };
  return { anita, o, d, other, pickup, drop, otherDrop, carrier, card };
}

test.describe('Booking availability API', () => {
  test('contracts: active and upcoming only, expired out, never another company’s', async ({ request }) => {
    const r = await ownRoute(request);
    const live = await r.carrier('Live Carrier');
    const old = await r.carrier('Expired Carrier');
    const later = await r.carrier('Later Carrier');
    const line = (rate: number, truckType = '32ft MXL', origin = r.o, destination = r.d) => ({ origin, destination, truckType, rate, transitDays: 2 });
    await r.card(live.id, { validTo: day(10) }, [line(21000), line(19000, '32ft SXL'), line(25000, '32ft MXL', r.o, r.other)]);
    await r.card(old.id, { validTo: day(-3) }, [line(18000)]);
    await r.card(later.id, { validFrom: day(40) }, [line(17000)]);

    const res = await r.anita.get('/bookings/contracts');
    expect(res.status()).toBe(200);
    const { contracts } = await res.json();
    const mine = contracts.find((c: { carrierId: string }) => c.carrierId === live.id);
    expect(mine).toMatchObject({ carrierName: live.name, validTo: day(10), startsLater: false, expiringSoon: true, routeCount: 2, truckTypes: ['32ft MXL', '32ft SXL'] });
    const route = mine.routes.find((x: { destination: string }) => x.destination === r.d);
    expect(route).toMatchObject({ origin: r.o, truckTypes: ['32ft MXL', '32ft SXL'], rateFrom: 19000 });
    expect(contracts.some((c: { carrierId: string }) => c.carrierId === old.id)).toBe(false);
    expect(contracts.find((c: { carrierId: string }) => c.carrierId === later.id)).toMatchObject({ startsLater: true, validFrom: day(40) });

    // Another company sees none of these, and its own contracts never show for Anita.
    const meera = await asUser(request, USERS.otherShipper);
    const theirs = (await (await meera.get('/bookings/contracts')).json()).contracts as { carrierId: string; carrierName: string }[];
    expect(theirs.some((c) => [live.id, old.id, later.id].includes(c.carrierId))).toBe(false);
    const ids = new Set(contracts.map((c: { id: string }) => c.id));
    const theirCards = (await (await meera.get('/bookings/contracts')).json()).contracts as { id: string }[];
    for (const t of theirCards) expect(ids.has(t.id)).toBe(false);
  });

  test('CONTRACT: ticked carriers at the contract rate, others listed, uncovered with a reason, bad ids ignored', async ({ request }) => {
    const r = await ownRoute(request);
    const a = await r.carrier('Alpha');
    const b = await r.carrier('Bravo');
    const ended = await r.carrier('Ended');
    const starts = await r.carrier('Starts');
    const wrong = await r.carrier('Wrong');
    const lines = (rate: number) => [{ origin: r.o, destination: r.d, truckType: '32ft MXL', rate, transitDays: 3 }, { origin: r.o, destination: r.d, truckType: '19ft', rate: rate - 5000 }];
    await r.card(a.id, {}, lines(30000));
    await r.card(b.id, {}, lines(32000));
    await r.card(ended.id, { validTo: day(-5) }, lines(20000));
    await r.card(starts.id, { validFrom: day(50) }, lines(20000));
    await r.card(wrong.id, {}, [{ origin: r.o, destination: r.other, truckType: '32ft MXL', rate: 20000 }]);
    // A carrier on the lane only, and an unrelated company's carrier id: neither is a contract.
    const meera = await asUser(request, USERS.otherShipper);
    const foreign = (await (await meera.post('/carriers', { name: `Foreign ${uniq()}`, phone: mobile() })).json()).carrier;
    await meera.put(`/rate-cards/${foreign.id}`, { lines: [{ origin: r.o, destination: r.d, truckType: '32ft MXL', rate: 1000 }] });

    const base = { mode: 'CONTRACT', pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, truckType: '32ft MXL', pickupDate: day(3) };
    const body = await avail(r.anita, { ...base, carrierIds: [a.id, ended.id, starts.id, wrong.id, foreign.id, 'nope'].join(',') });
    expect(body).toMatchObject({ ready: true, mode: 'CONTRACT', route: { origin: r.o, destination: r.d }, date: day(3), dateChosen: true });
    expect(body.carriers.map((c: Row) => c.id)).toEqual([a.id]);
    expect(row(body.carriers, a.id)).toMatchObject({ selected: true, onContract: true, onLane: false });
    const mxl = row(body.carriers, a.id).trucks.find((t) => t.truckType === '32ft MXL')!;
    expect(mxl).toMatchObject({ rate: 30000, matches: true, capacity: expect.stringContaining('T'), fleet: 'UNKNOWN', freeCount: null });
    expect(row(body.carriers, a.id).trucks.find((t) => t.truckType === '19ft')).toMatchObject({ rate: 25000, matches: false });
    expect(row(body.carriers, a.id).fleet).toBe('UNKNOWN');
    expect(body.otherContracts.map((c: Row) => c.id)).toEqual([b.id]);
    expect(row(body.otherContracts, b.id).selected).toBe(false);
    const reasons = Object.fromEntries(body.uncovered.map((u: { id: string; reason: string }) => [u.id, u.reason]));
    expect(Object.keys(reasons).sort()).toEqual([ended.id, starts.id, wrong.id].sort());
    expect(reasons[wrong.id]).toBe(`${wrong.name}'s contract does not cover ${r.o} → ${r.d}.`);
    expect(reasons[starts.id]).toMatch(/contract starts on \d{1,2} \w{3} \d{4}\.$/);
    expect(reasons[ended.id]).toMatch(/contract ended on \d{1,2} \w{3} \d{4}\.$/);
    expect(body.summary).toEqual({ carriers: 1, withMatchingTruck: 0, withFreeTruck: 0, freeTrucks: 0, unknownFleet: 1 });
    expect(body.otherMode).toEqual({ mode: 'BROADCAST', carriers: 2 });
    expect(body.message).toBeNull();

    // No ticks: every covering contract is "other".
    const none = await avail(r.anita, base);
    expect(none.carriers).toEqual([]);
    expect(none.otherContracts.map((c: Row) => c.id).sort()).toEqual([a.id, b.id].sort());
    expect(none.message).toBeNull();
  });

  test('BROADCAST: contract and lane carriers, rate only for own contract lines; truck types and capacities', async ({ request }) => {
    const r = await ownRoute(request);
    const c = await r.carrier('Contracted');
    const l = await r.carrier('Laneonly');
    const un = await r.carrier('Unlisted');
    await r.card(c.id, {}, [{ origin: r.o, destination: r.d, truckType: '32ft MXL', rate: 41000, transitDays: 2 }]);
    const lane = await r.anita.post('/lanes', { origin: r.o, destination: r.d, truckType: '32ft SXL', carrierIds: [l.id, c.id] });
    expect(lane.status(), await lane.text()).toBe(201);
    // A carrier with a rate card that the shipper has taken out of its list is never shown.
    await r.card(un.id, {}, [{ origin: r.o, destination: r.d, truckType: '32ft MXL', rate: 39000 }]);
    expect((await r.anita.patch(`/carriers/${un.id}`, { isActive: false })).status()).toBe(200);

    const body = await avail(r.anita, { mode: 'BROADCAST', pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, pickupDate: day(2), weightTonnes: '10' });
    expect(body.carriers.map((x: Row) => x.id).sort()).toEqual([c.id, l.id].sort());
    expect(body.carriers.every((x: Row) => x.selected)).toBe(true);
    const cc = row(body.carriers, c.id);
    expect(cc).toMatchObject({ onContract: true, onLane: true });
    expect(cc.trucks.map((t) => t.truckType)).toEqual(['32ft MXL', '32ft SXL']);
    expect(cc.trucks[0].rate).toBe(41000);
    expect(cc.trucks[1].rate).toBeNull();
    expect(cc.trucks.every((t) => t.matches)).toBe(true); // no truck type asked: all match
    const ll = row(body.carriers, l.id);
    expect(ll).toMatchObject({ onContract: false, onLane: true });
    expect(ll.trucks).toEqual([expect.objectContaining({ truckType: '32ft SXL', rate: null, capacity: '7–9 T' })]);
    expect(body.otherContracts).toEqual([]);
    expect(body.uncovered).toEqual([]);
    expect(body.otherMode).toEqual({ mode: 'CONTRACT', carriers: 1 });
    expect(body.notes.some((n: string) => /reserved/.test(n))).toBe(true);

    // A truck type asked for narrows only the fleet part, and a body type is said not to be checked.
    const sxl = await avail(r.anita, { mode: 'BROADCAST', pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, truckType: '32ft SXL', bodyType: 'Reefer' });
    expect(sxl.carriers).toHaveLength(2);
    expect(row(sxl.carriers, c.id).trucks.map((t) => [t.truckType, t.matches])).toEqual([['32ft MXL', false], ['32ft SXL', true]]);
    expect(sxl.summary).toMatchObject({ carriers: 2, withMatchingTruck: 0, unknownFleet: 2 });
    expect(sxl.dateChosen).toBe(false);
    expect(sxl.notes.some((n: string) => /Body type/.test(n))).toBe(true);
    expect((await avail(r.anita, { mode: 'BROADCAST', pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, pickupDate: 'tomorrow' })).dateChosen).toBe(false);
  });

  test('a truck type nobody covers: carriers stay, matches false, message says so; no carriers: message and alternatives', async ({ request }) => {
    const r = await ownRoute(request);
    const c = await r.carrier('Onlymxl');
    await r.card(c.id, {}, [
      { origin: r.o, destination: r.d, truckType: '32ft MXL', rate: 30000 },
      { origin: r.o, destination: r.other, truckType: '32ft SXL', rate: 26000 },
    ]);
    const q = { mode: 'CONTRACT', pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, carrierIds: c.id, pickupDate: day(2) };
    const none = await avail(r.anita, { ...q, truckType: '19ft' });
    expect(none.carriers).toHaveLength(1);
    expect(none.carriers[0].trucks.every((t: { matches: boolean }) => !t.matches)).toBe(true);
    expect(none.summary.withMatchingTruck).toBe(0);
    expect(none.message).toMatch(/No matching truck availability found for this route/);

    const solo = (await (await r.anita.post('/addresses', { ...LOC, name: `Avail solo ${uniq()}`, city: cap(letters()), line1: 'x', kind: 'BOTH' })).json()).address;
    const nobody = await avail(r.anita, { mode: 'BROADCAST', pickupAddressId: solo.id, dropAddressId: r.drop.id });
    expect(nobody).toMatchObject({ ready: true, carriers: [], message: 'No matching truck availability found for this route.', summary: { carriers: 0 } });
    expect(nobody.alternatives).toEqual([expect.objectContaining({ origin: r.o, destination: r.d, carriers: 1, truckTypes: ['32ft MXL'] })]);
    const sharing = await avail(r.anita, { mode: 'CONTRACT', pickupAddressId: r.pickup.id, dropAddressId: solo.id });
    expect(sharing.message).toMatch(/No matching truck availability/);
    expect(sharing.alternatives.map((a: { destination: string }) => a.destination).sort()).toEqual([r.d, r.other].sort());
    expect(nobody.alternatives.length).toBeLessThanOrEqual(4);
  });

  test('a retired truck type is no cover; an impossible date counts as no date', async ({ request }) => {
    const r = await ownRoute(request);
    const both = await r.carrier('Bothtypes');
    const oldOnly = await r.carrier('Retiredonly');
    await r.card(both.id, {}, [{ origin: r.o, destination: r.d, truckType: '32ft MXL', rate: 30000 }]);
    await r.card(oldOnly.id, {}, [{ origin: r.o, destination: r.other, truckType: '32ft MXL', rate: 20000 }]);
    // 14ft is retired: no API can put it on a card, so the lines are added directly.
    db(`for (const [cid, to] of [['${both.id}','${r.d}'],['${oldOnly.id}','${r.d}']]) { const c = await p.rateCard.findFirst({ where: { carrierId: cid } }); await p.rateCardLine.create({ data: { rateCardId: c.id, origin: '${r.o}', destination: to, truckType: '14ft', rate: 9000 } }); }`);

    const q = { pickupAddressId: r.pickup.id, dropAddressId: r.drop.id };
    const bc = await avail(r.anita, { mode: 'BROADCAST', ...q });
    expect(bc.carriers.map((c: Row) => c.id)).toEqual([both.id]);
    expect(row(bc.carriers, both.id).trucks.map((t) => t.truckType)).toEqual(['32ft MXL']);
    const ct = await avail(r.anita, { mode: 'CONTRACT', ...q, carrierIds: `${both.id},${oldOnly.id}` });
    expect(ct.carriers.map((c: Row) => c.id)).toEqual([both.id]);
    expect(ct.uncovered.map((u: { id: string }) => u.id)).toEqual([oldOnly.id]);
    const { contracts } = await (await r.anita.get('/bookings/contracts')).json();
    const mine = contracts.find((c: { carrierId: string }) => c.carrierId === both.id);
    expect(mine.truckTypes).toEqual(['32ft MXL']);
    expect(mine.routes.every((x: { truckTypes: string[] }) => !x.truckTypes.includes('14ft'))).toBe(true);
    expect(contracts.find((c: { carrierId: string }) => c.carrierId === oldOnly.id).truckTypes).toEqual(['32ft MXL']);

    // 2026-02-31 looks like a date but is not one: no date chosen, the day is today.
    // Only days a booking could have: a past or far date is read as not chosen.
    for (const d of [day(-1), day(61)])
      expect((await avail(r.anita, { mode: 'BROADCAST', ...q, pickupDate: d })).dateChosen).toBe(false);
    const bad = await avail(r.anita, { mode: 'BROADCAST', ...q, pickupDate: '2026-02-31' });
    expect(bad).toMatchObject({ dateChosen: false });
    expect(bad.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(bad.date).not.toBe('2026-02-31');
    expect((await avail(r.anita, { mode: 'BROADCAST', ...q, pickupDate: day(2) })).dateChosen).toBe(true);
  });

  test('not ready: same address, wrong kind, missing, another company’s address; bad mode is 400', async ({ request }) => {
    const r = await ownRoute(request);
    const same = await avail(r.anita, { mode: 'CONTRACT', pickupAddressId: r.pickup.id, dropAddressId: r.pickup.id });
    expect(same).toMatchObject({ ready: false, carriers: [], route: null });
    expect(same.message).toMatch(/same address/);
    const kind = await avail(r.anita, { mode: 'BROADCAST', pickupAddressId: r.drop.id, dropAddressId: r.pickup.id });
    expect(kind.ready).toBe(false);
    expect(kind.message).toBeTruthy();
    expect((await avail(r.anita, { mode: 'BROADCAST' })).ready).toBe(false);
    const meera = await asUser(request, USERS.otherShipper);
    const foreign = await avail(meera, { mode: 'BROADCAST', pickupAddressId: r.pickup.id, dropAddressId: r.drop.id });
    expect(foreign).toMatchObject({ ready: false, carriers: [] });
    await avail(r.anita, { mode: 'ANYTHING', pickupAddressId: r.pickup.id, dropAddressId: r.drop.id }, 400);
    await avail(r.anita, { pickupAddressId: r.pickup.id, dropAddressId: r.drop.id }, 400);
  });

  test('fleet: free count, capacity, busy truck (really assigned), expired paper on the pickup day, inactive truck', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const vijay = await asUser(request, USERS.carrier);
    await awardedTrip(request, anita, r, { pune: true }); // Kaveri has accepted a load from Anita, so its free trucks show
    const base = { mode: 'CONTRACT', pickupAddressId: r.chakan, dropAddressId: r.medchal, carrierIds: r.kaveri, truckType: '32ft SXL' };
    const free = async (extra: Record<string, string> = {}) => {
      const body = await avail(anita, { ...base, pickupDate: day(3), ...extra });
      const k = row(body.carriers, r.kaveri);
      return { fleet: k.fleet, n: k.trucks.find((t) => t.truckType === '32ft SXL')!.freeCount ?? 0, state: k.trucks.find((t) => t.truckType === '32ft SXL')!.fleet, body };
    };
    const start3 = await free();
    const start10 = await free({ pickupDate: day(10) });
    expect(['FREE', 'NONE_FREE']).toContain(start3.fleet);

    // A new 9 t truck with insurance valid to day 5: counted for day 3, not for day 10.
    const t = (await (await vijay.post('/carrier/trucks', { number: truckNo(), truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, ...docs(5) })).json()).truck as { id: string; number: string };
    expect((await free()).n).toBe(start3.n + 1);
    expect((await free({ pickupDate: day(10) })).n).toBe(start10.n);
    // Weight: 9 t fits the truck, 12 t does not (and no other SXL truck carries it).
    expect((await free({ weightTonnes: '8' })).n).toBe(start3.n + 1);
    const heavy = await free({ weightTonnes: '12' });
    expect(heavy.n).toBe(0);
    expect(heavy.state).toBe('NO_TRUCK');

    // Deactivated: not shown any more.
    await vijay.patch(`/carrier/trucks/${t.id}`, { isActive: false });
    expect((await free()).n).toBe(start3.n);
    await vijay.patch(`/carrier/trucks/${t.id}`, { isActive: true });
    expect((await free()).n).toBe(start3.n + 1);

    // A real assignment through the carrier API makes it busy: the count drops, whoever the shipper is.
    const driver = (await (await vijay.post('/carrier/drivers', { name: `Avail Driver ${uniq()}`, phone: `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, licenceNumber: licence(), licenceClass: 'HGV', licenceExpiry: day(700) })).json()).driver as { id: string };
    const trip = await book(anita, r, { ...PUNE(r), pickupDate: day(3), reportingAt: `${day(3)}T09:00` });
    expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    expect(trip.offeredTo.id).toBe(r.kaveri);
    const before = await free();
    const asg = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: t.id, driverId: driver.id, pickupEta: new Date(Date.now() + 6 * 3600_000).toISOString() });
    expect(asg.status(), await asg.text()).toBe(200);
    const after = await free();
    expect(after.n).toBe(before.n - 1);

    // The shipper never sees plates, drivers or trips in any of it.
    const raw = JSON.stringify(after.body);
    expect(raw).not.toContain(t.number);
    expect(raw).not.toContain('Avail Driver');
    expect(raw).not.toContain(trip.number);
    expect(raw).not.toMatch(/plate|driver|tripNumber|"trips?"|truckNumber|"number"/i);

    // Preview carries the same picture for the carriers asked.
    const pv = await anita.post('/bookings/preview', {
      ...PUNE(r), pickupDate: day(3), reportingAt: `${day(3)}T09:00`, sourcingMode: 'CONTRACT', carrierIds: [r.kaveri],
    });
    expect(pv.status(), await pv.text()).toBe(200);
    const { availability } = await pv.json();
    expect(availability.carriers).toEqual([{ id: r.kaveri, name: 'Kaveri Roadlines', fleet: expect.stringMatching(/FREE|NONE_FREE/), freeCount: after.n }]);
    expect(availability.text).toBe(after.n ? `${after.n} free 32ft SXL ${after.n === 1 ? 'truck' : 'trucks'} at 1 of 1 carrier; the carrier assigns the truck after accepting` : 'No free 32ft SXL trucks at 1 carrier; the carrier assigns the truck after accepting');
  });

  test('free trucks show only after the carrier has accepted a load from this shipper', async ({ request }) => {
    const meera = await asUser(request, USERS.otherShipper);
    const vijay = await asUser(request, USERS.carrier);
    // Kaveri has a truck of this type, and Meera lists Kaveri without Kaveri agreeing to anything.
    const made = await vijay.post('/carrier/trucks', { number: truckNo(), truckType: '22ft container', ownership: 'OWN', ...docs() });
    expect(made.status(), await made.text()).toBe(201);
    await meera.post('/carriers', { name: 'Kaveri Roadlines', phone: mobile() }); // refused when listed by an earlier run: fine
    const kaveri = ((await (await meera.get('/carriers')).json()).carriers as { id: string; name: string }[]).find((c) => c.name === 'Kaveri Roadlines')!;
    const o = cap(letters());
    const d = cap(letters());
    const addr = async (name: string, city: string, kind: string) =>
      (await (await meera.post('/addresses', { ...LOC, name: `${name} ${uniq()}`, city, line1: 'Test road', kind })).json()).address as { id: string };
    const pickup = await addr('Seen pickup', o, 'PICKUP');
    const drop = await addr('Seen drop', d, 'DROP');
    const card = await meera.put(`/rate-cards/${kaveri.id}`, { lines: [{ origin: o, destination: d, truckType: '22ft container', rate: 20000, transitDays: 2 }] });
    expect([200, 201], await card.text()).toContain(card.status());

    const body = { pickupAddressId: pickup.id, dropAddressId: drop.id, truckType: '22ft container', pickupDate: day(2), reportingAt: `${day(2)}T09:00`, materials: [{ name: 'Paint', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 5, sourcingMode: 'CONTRACT', carrierIds: [kaveri.id] };
    const look = async () => {
      const out: { fleet: string; freeCount: number | null; notes: string[] }[] = [];
      for (const mode of ['CONTRACT', 'BROADCAST']) {
        const a = await avail(meera, { mode, pickupAddressId: pickup.id, dropAddressId: drop.id, truckType: '22ft container', pickupDate: day(2), carrierIds: kaveri.id });
        out.push({ ...row(a.carriers, kaveri.id).trucks[0], notes: a.notes });
      }
      const pv = await meera.post('/bookings/preview', body);
      expect(pv.status(), await pv.text()).toBe(200);
      return { out, preview: (await pv.json()).availability };
    };
    const hidden = (x: Awaited<ReturnType<typeof look>>) => {
      for (const t of x.out) {
        expect(t).toMatchObject({ fleet: 'UNKNOWN', freeCount: null });
        expect(t.notes.join(' ')).toContain('only for carriers that have accepted a load from you');
      }
      expect(x.preview.carriers).toEqual([{ id: kaveri.id, name: 'Kaveri Roadlines', fleet: 'UNKNOWN', freeCount: null }]);
      expect(x.preview.text).toBe('Free trucks are not known for the carriers asked; the carrier assigns the truck after accepting');
    };

    hidden(await look());
    // Booking alone is not enough: the carrier has only been asked.
    const res = await meera.post('/bookings', body);
    expect(res.status(), await res.text()).toBe(201);
    const { trip } = await res.json();
    hidden(await look());
    // Accepted: the counts show.
    expect((await carrierAccepts(request, trip.number, kaveri.id)).status()).toBe(200);
    const seen = await look();
    for (const t of seen.out) {
      expect(t.fleet).toBe('FREE');
      expect(t.freeCount).toBeGreaterThan(0);
      expect(t.notes.join(' ')).not.toContain('only for carriers');
    }
    expect(seen.preview.carriers[0].fleet).toBe('FREE');
  });

  test('GETs create nothing; the carrier role is refused; preview still never blocks', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const vijay = await asUser(request, USERS.carrier);
    const count = async () => ({
      trips: ((await (await anita.get('/trips')).json()) as { trips: unknown[] }).trips.length,
      shipperNotes: ((await (await anita.get('/notifications')).json()) as { notifications: unknown[] }).notifications.length,
      carrierNotes: ((await (await vijay.get('/notifications')).json()) as { notifications: unknown[] }).notifications.length,
      loads: JSON.stringify((await (await vijay.get('/carrier/loads')).json())).length,
    });
    const before = await count();
    for (const mode of ['CONTRACT', 'BROADCAST'])
      await avail(anita, { mode, pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: day(1), truckType: '32ft MXL', weightTonnes: '10', carrierIds: r.deccan });
    expect((await anita.get('/bookings/contracts')).status()).toBe(200);
    expect(await count()).toEqual(before);

    for (const path of ['/bookings/contracts', `/bookings/route-availability?${qs({ mode: 'CONTRACT', pickupAddressId: r.ambattur, dropAddressId: r.hosur })}`]) {
      const res = await vijay.get(path);
      expect([403, 404]).toContain(res.status());
    }
    for (const path of ['/assistant/guide/booking-contracts', '/assistant/guide/route-availability?mode=CONTRACT']) {
      const res = await vijay.get(path);
      expect([403, 404]).toContain(res.status());
    }
  });

  test('chat endpoints give what the web endpoints give', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const addresses = (await (await anita.get('/addresses')).json()).addresses as { id: string; name: string; city: string }[];
    const label = (id: string) => { const a = addresses.find((x) => x.id === id)!; return `${a.name}, ${a.city}`; };
    const web = await (await anita.get('/bookings/contracts')).json();
    const chat = await anita.get('/assistant/guide/booking-contracts');
    expect(chat.status()).toBe(200);
    expect(await chat.json()).toEqual(web);

    for (const mode of ['CONTRACT', 'BROADCAST']) {
      const w = await avail(anita, { mode, pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: day(2), truckType: '32ft MXL', weightTonnes: '12', carrierIds: `${r.deccan},${r.kaveri}` });
      const c = await anita.get(`/assistant/guide/route-availability?${qs({ mode, pickup: label(r.ambattur), drop: label(r.hosur), pickupDate: day(2), truckType: '32ft MXL', weight: '12000', weightUnit: 'kg', carrierIds: `${r.deccan},${r.kaveri}` })}`);
      expect(c.status(), await c.text()).toBe(200);
      expect(await c.json()).toEqual(w);
    }
    const bad = await anita.get(`/assistant/guide/route-availability?${qs({ mode: 'NOPE', pickup: label(r.ambattur), drop: label(r.hosur) })}`);
    expect(bad.status()).toBe(400);
    const unknown = await (await anita.get(`/assistant/guide/route-availability?${qs({ mode: 'CONTRACT', pickup: 'Nowhere Depot', drop: label(r.hosur) })}`)).json();
    expect(unknown.ready).toBe(false);
  });

  test('tenant isolation: another shipper’s carriers and fleets never show', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const meera = await asUser(request, USERS.otherShipper);
    const body = await avail(anita, { mode: 'BROADCAST', pickupAddressId: r.ambattur, dropAddressId: r.hosur });
    // Carriers both shippers list (Deccan, and Kaveri once another test adds it to Meera's list) are legitimately visible to Anita.
    const anitaIds = new Set(((await (await anita.get('/carriers')).json()).carriers as { id: string }[]).map((c) => c.id));
    const meeraCarriers = ((await (await meera.get('/carriers')).json()).carriers as { id: string; name: string }[]).filter((c) => !anitaIds.has(c.id));
    for (const c of meeraCarriers) expect(JSON.stringify(body)).not.toContain(c.id);
    expect(body.carriers.length).toBeGreaterThan(0);
  });
});
