import { expect, test, type APIRequestContext } from '@playwright/test';
import { LOC, USERS, asUser, uniq } from './helpers';
import { shipperHead } from './trips.helpers';
import { addDriver, addLeave, addTruck, busyTrip, dbJson } from './fleet.helpers';

/**
 * Contract and Broadcast only ask carriers that have a free truck of the type AND a free, licensed driver (not on leave)
 * on the pickup day. A carrier with no fleet recorded is left out. When nobody is free the booking is refused with the
 * nearest days that have someone. The shipper never sees truck numbers, drivers or other shippers' trips.
 */
type Client = Awaited<ReturnType<typeof asUser>>;

const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const letters = () => Array.from({ length: 7 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const phone = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;
const ANITA = USERS.shipperHead.email;
const TRUCK = '32ft MXL';

/** A route of its own (fresh cities) with a contract rate card for each carrier made, so nothing else interferes. */
async function route(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const o = cap(letters());
  const d = cap(letters());
  const addr = async (name: string, city: string, kind: string) =>
    (await (await anita.post('/addresses', { ...LOC, name: `${name} ${uniq()}`, city, line1: 'Test road', kind })).json()).address as { id: string; name: string; city: string };
  const pickup = await addr('Free pickup', o, 'PICKUP');
  const drop = await addr('Free drop', d, 'DROP');
  let rate = 20000;
  const carrier = async (label: string) => {
    const c = (await (await anita.post('/carriers', { name: `${label} ${uniq()}`, phone: phone() })).json()).carrier as { id: string; name: string };
    const res = await anita.put(`/rate-cards/${c.id}`, { lines: [{ origin: o, destination: d, truckType: TRUCK, rate: (rate += 500), transitDays: 1 }] });
    expect([200, 201], await res.text()).toContain(res.status());
    return c;
  };
  const body = (pickupDay: string, mode: 'CONTRACT' | 'BROADCAST', over: Record<string, unknown> = {}) => ({
    pickupAddressId: pickup.id,
    dropAddressId: drop.id,
    pickupDate: pickupDay,
    reportingAt: `${pickupDay}T09:00`,
    truckType: TRUCK,
    materials: [{ name: 'Rice bags', packageQty: 10, packageUnit: 'Cartons' }],
    weightTonnes: 14,
    sourcingMode: mode,
    ...over,
  });
  const info = async (pickupDay: string) =>
    (await (await anita.get(`/bookings/lane-info?${new URLSearchParams({ pickupAddressId: pickup.id, dropAddressId: drop.id, truckType: TRUCK, pickupDate: pickupDay, weightTonnes: '14' })}`)).json()) as {
      contract: { carriers: { id: string; name: string }[] };
      broadcast: { count: number };
      leftOut: number;
      unavailable: null | { message: string; freeDays: string[] };
    };
  return { anita, o, d, pickup, drop, carrier, body, info };
}
const ids = (list: { id: string }[]) => list.map((c) => c.id).sort();

test.describe('Booking asks only carriers with a free truck and driver that day', () => {
  test('a free truck without a qualified free driver is left out; with one it is asked', async ({ request }) => {
    const r = await route(request);
    const noDriver = await r.carrier('No Driver Carrier');
    const lightLicence = await r.carrier('Light Licence Carrier');
    const ok = await r.carrier('Qualified Carrier');
    addTruck(noDriver.id);
    addTruck(lightLicence.id);
    addDriver(lightLicence.id, 'LGV'); // a light licence does not cover a 30 t 32ft truck
    addTruck(ok.id);
    addDriver(ok.id, 'HGV');
    const when = day(3);

    expect(ids((await r.info(when)).contract.carriers)).toEqual([ok.id]);
    // Contract: a carrier with no free truck and driver is refused; the free one is offered the load.
    for (const busy of [noDriver.id, lightLicence.id]) {
      const no = await r.anita.post('/bookings', r.body(when, 'CONTRACT', { carrierIds: [busy] }));
      expect(no.status(), await no.text()).toBe(409);
      expect((await no.json()).error.code).toBe('NO_FREE_CARRIER');
    }
    const res = await r.anita.post('/bookings', r.body(when, 'CONTRACT', { carrierIds: [ok.id] }));
    expect(res.status(), await res.text()).toBe(201);
    expect(((await res.json()).trip.offeredTo as { id: string }[]).map((c) => c.id)).toEqual([ok.id]);
    // Broadcast: the same.
    const b = await r.anita.post('/bookings', r.body(when, 'BROADCAST'));
    expect(b.status(), await b.text()).toBe(201);
    expect((await b.json()).trip.carriersInvited).toBe(1);
  });

  test('busy on the day: left out; free on a later day: asked again', async ({ request }) => {
    const r = await route(request);
    const c = await r.carrier('Busy Carrier');
    const t = addTruck(c.id);
    const d = addDriver(c.id);
    busyTrip(ANITA, c.id, t.id, d.id, day(5)); // holds the truck and driver from day 5 for the default two more days
    expect((await r.info(day(5))).contract.carriers).toEqual([]);
    expect((await r.info(day(6))).contract.carriers).toEqual([]);
    expect(ids((await r.info(day(8))).contract.carriers)).toEqual([c.id]);
    const later = await r.anita.post('/bookings', r.body(day(8), 'CONTRACT', { carrierIds: [c.id] }));
    expect(later.status(), await later.text()).toBe(201);
  });

  test('a driver on leave that day is not free', async ({ request }) => {
    const r = await route(request);
    const c = await r.carrier('Leave Carrier');
    addTruck(c.id);
    const d = addDriver(c.id);
    addLeave(c.id, d.id, day(10), day(12));
    expect((await r.info(day(11))).contract.carriers).toEqual([]);
    expect(ids((await r.info(day(14))).contract.carriers)).toEqual([c.id]);
  });

  test('no trucks or drivers recorded: never asked, in Contract or Broadcast', async ({ request }) => {
    const r = await route(request);
    const empty = await r.carrier('No Fleet Carrier');
    const info = await r.info(day(3));
    expect(info.contract.carriers).toEqual([]);
    expect(info.broadcast.count).toBe(0);
    const res = await r.anita.post('/bookings', r.body(day(3), 'CONTRACT', { carrierIds: [empty.id] }));
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe('NO_FREE_CARRIER');
    const b = await r.anita.post('/bookings', r.body(day(3), 'BROADCAST'));
    expect(b.status()).toBe(409);
  });

  test('nobody free: refused in the preview and on create, with the nearest free days', async ({ request }) => {
    const r = await route(request);
    const c = await r.carrier('Only Carrier');
    const t = addTruck(c.id);
    const d = addDriver(c.id);
    busyTrip(ANITA, c.id, t.id, d.id, day(4)); // busy days 4 to 6; free from day 7
    const when = day(4);
    const info = await r.info(when);
    expect(info.unavailable?.freeDays).toEqual([day(7), day(8), day(9)]);
    expect(info.unavailable?.message).toMatch(/^No carrier has a free 32ft MXL and driver on \w{3} \d+ \w{3}\. Free on: /);

    for (const mode of ['CONTRACT', 'BROADCAST'] as const) {
      const extra = mode === 'CONTRACT' ? { carrierIds: [c.id] } : {};
      for (const path of ['/bookings/preview', '/bookings']) {
        const res = await r.anita.post(path, r.body(when, mode, extra));
        expect(res.status(), `${mode} ${path}`).toBe(409);
        const { error } = await res.json();
        expect(error.code).toBe('NO_FREE_CARRIER');
        expect(error.fields.freeDays).toBe([day(7), day(8), day(9)].join(','));
        expect(error.message).toContain('Free on:');
      }
    }
    // Choosing one of those days works.
    expect((await r.anita.post('/bookings/preview', r.body(day(7), 'BROADCAST'))).status()).toBe(200);
  });

  test('too heavy for every truck: said on the weight, with a limit only for a carrier worked with, and no day suggested', async ({ request }) => {
    for (const workedWith of [true, false]) {
      const r = await route(request);
      const c = await r.carrier(`Small Truck Carrier ${workedWith}`);
      const t = addTruck(c.id, TRUCK, 7000);
      const d = addDriver(c.id);
      if (workedWith) busyTrip(ANITA, c.id, t.id, d.id, day(30));
      const less = workedWith ? '7 t or less per truck' : 'a lower weight per truck';
      const text = `14 t is too heavy for the trucks available on ${r.o} → ${r.d}. Try ${less}, or book the load as separate trucks.`;

      const info = await r.info(day(3));
      expect(info.unavailable).toEqual({ message: text, freeDays: [], field: 'weightTonnes' });
      const no = await r.anita.post('/bookings', r.body(day(3), 'BROADCAST'));
      expect(no.status(), await no.text()).toBe(409);
      const { error } = await no.json();
      expect(error).toMatchObject({ code: 'NO_FREE_CARRIER', message: text, fields: { weightTonnes: text, freeDays: '' } });
      expect(error.fields.pickupDate).toBeUndefined();

      // The chat, with no truck named: the weight is asked again, not the pickup time.
      const card = await r.anita.post('/assistant/guide/booking', {
        quick: true,
        values: { pickup: `${r.pickup.name}, ${r.o}`, drop: `${r.drop.name}, ${r.d}`, material: 'Rice bags', weight: '14', weightUnit: 'tonnes', pickupDate: day(3), reportingAt: `${day(3)}T09:00` },
      });
      const said = (await card.json()) as { error?: string; fields?: Record<string, string>; freeDays?: unknown };
      expect(said.fields).toEqual({ weight: text });
      expect(said.freeDays).toBeUndefined();
      // A weight the truck takes is accepted.
      expect((await r.anita.post('/bookings/preview', r.body(day(3), 'BROADCAST', { weightTonnes: 7 }))).status()).toBe(200);
    }
  });

  test('a big enough truck that is only busy is a date problem, not a weight problem', async ({ request }) => {
    const r = await route(request);
    const c = await r.carrier('Big Busy Carrier');
    addTruck(c.id);
    const d = addDriver(c.id);
    addLeave(c.id, d.id, day(3), day(10));
    const info = await r.info(day(3));
    expect(info.unavailable?.message).toMatch(/None is free in the next 7 days either; try another date\.$/);
    const no = await r.anita.post('/bookings', r.body(day(3), 'BROADCAST'));
    expect((await no.json()).error.fields.weightTonnes).toBeUndefined();
  });

  test('the assistant card re-checks at Confirm: a carrier that became busy is dropped and said so; none left is refused', async ({ request }) => {
    const r = await route(request);
    const stays = await r.carrier('Stays Free Carrier');
    const goes = await r.carrier('Becomes Busy Carrier');
    addTruck(stays.id);
    addDriver(stays.id);
    const tg = addTruck(goes.id);
    const dg = addDriver(goes.id);
    const when = day(3);
    const values = {
      pickup: `${r.pickup.name}, ${r.o}`,
      drop: `${r.drop.name}, ${r.d}`,
      material: 'Rice bags',
      weight: '14',
      weightUnit: 'tonnes',
      pickupDate: when,
      reportingAt: `${when}T09:00`,
      truckType: TRUCK,
      sourcingMode: 'Broadcast - carriers quote, you award',
    };
    const card = async () => {
      const res = await r.anita.post('/assistant/guide/booking', { quick: true, values });
      expect(res.status(), await res.text()).toBe(200);
      return res.json() as Promise<{ reply: string; action?: { id: string; select: { options: { id: string; name: string }[] } } }>;
    };
    const first = await card();
    expect(first.action!.select.options.map((o) => o.id).sort()).toEqual(ids([stays, goes]));
    expect(first.reply).toContain('**2 carriers**');
    // Between the card and Confirm, one carrier's only truck and driver are given a load on that day.
    busyTrip(ANITA, goes.id, tg.id, dg.id, when);
    const done = await r.anita.post(`/assistant/actions/${first.action!.id}/confirm`);
    expect(done.status(), await done.text()).toBe(200);
    const result = (await done.json()).result as { message: string; tripId: string };
    expect(result.message).toMatch(/^Booked SH-\d+\. 1 usual carrier was left out: no free truck or driver that day\.$/);
    const trip = (await (await r.anita.get(`/trips/${result.tripId}`)).json()).trip;
    expect(JSON.stringify(trip)).toContain(stays.name);
    expect(JSON.stringify(trip)).not.toContain(goes.name);

    // Nobody left: a new card cannot be prepared for that day, and a card made earlier is refused at Confirm.
    const second = await card();
    expect(second.action!.select.options.map((o) => o.id)).toEqual([stays.id]);
    const own = busyTripFor(stays.id);
    busyTrip(ANITA, stays.id, own.truck, own.driver, when);
    const refused = await r.anita.post(`/assistant/actions/${second.action!.id}/confirm`);
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error.code).toBe('NO_FREE_CARRIER');
  });

  test('the shipper never sees truck numbers, drivers, other shippers’ trips, or free counts of carriers it never worked with', async ({ request }) => {
    const r = await route(request);
    const usual = await r.carrier('Usual Carrier');
    const stranger = await r.carrier('Stranger Carrier');
    const tu = addTruck(usual.id);
    const du = addDriver(usual.id);
    const ts = addTruck(stranger.id);
    const ds = addDriver(stranger.id);
    // The shipper has worked with "usual" (a trip of its own that holds the truck on day 20) but never with "stranger".
    busyTrip(ANITA, usual.id, tu.id, du.id, day(20));
    // Another shipper's load holds the stranger's truck on day 25.
    const theirs = busyTrip(USERS.otherShipper.email, stranger.id, ts.id, ds.id, day(25));

    const seen: string[] = [];
    const keep = async (res: Awaited<ReturnType<Client['get']>>) => (seen.push(await res.text()), res);
    const query = (pickupDay: string) => new URLSearchParams({ pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, truckType: TRUCK, pickupDate: pickupDay, weightTonnes: '14' });
    // Day 25: the stranger is busy (left out), "usual" is free. Day 20: "usual" is busy.
    const lane25 = await (await keep(await r.anita.get(`/bookings/lane-info?${query(day(25))}`))).json();
    expect(lane25.leftOut).toBe(0); // the stranger is left out without a word
    expect(lane25.contract.unfree).not.toContain(stranger.id); // no reason is given for a carrier never worked with
    expect(lane25.contract.away).toContain(stranger.id);
    expect(lane25.contract.carriers.map((c: { id: string }) => c.id)).toEqual([usual.id]);
    const lane20 = await (await keep(await r.anita.get(`/bookings/lane-info?${query(day(20))}`))).json();
    // Only a carrier worked with is counted as left out; the stranger never is.
    expect(lane20.leftOut).toBe(1);
    expect(lane20.contract.unfree).toEqual([usual.id]);
    expect(lane20.contract.unfree).not.toContain(stranger.id);
    const lane23 = await (await keep(await r.anita.get(`/bookings/lane-info?${query(day(23))}`))).json();
    expect(lane23.leftOut).toBe(0);
    const prev = await keep(await r.anita.post('/bookings/preview', r.body(day(25), 'BROADCAST')));
    expect(prev.status()).toBe(200);
    expect((await prev.json()).leftOut).toBe(0);
    await keep(await r.anita.get(`/bookings/route-availability?${new URLSearchParams({ mode: 'BROADCAST', pickupAddressId: r.pickup.id, dropAddressId: r.drop.id, truckType: TRUCK, pickupDate: day(25) })}`));
    const refusal = await keep(await r.anita.post('/bookings/preview', r.body(day(20), 'CONTRACT', { carrierIds: [usual.id] })));
    expect(refusal.status()).toBe(409);
    const all = seen.join('\n');
    for (const secret of [tu.number, ts.number, du.name, ds.name, theirs.number]) expect(all, secret).not.toContain(secret);
    // The stranger's name is not told as "left out" either.
    expect(all).not.toContain('leftOutNames":["' + stranger.name);
  });
});

/** The truck and driver the free carrier owns, read back from the test database. */
function busyTripFor(carrierId: string) {
  return dbJson<{ truck: string; driver: string }>(
    `const t = await p.truck.findFirst({ where: { carrierId: '${carrierId}' } }); const d = await p.driver.findFirst({ where: { carrierId: '${carrierId}' } }); out({ truck: t.id, driver: d.id });`,
  );
}
