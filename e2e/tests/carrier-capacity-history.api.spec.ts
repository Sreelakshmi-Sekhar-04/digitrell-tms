import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { bookMode, carrierAccepts, carrierPasses, ownLane, refs, reportAt, tomorrow } from './trips.helpers';
import { carrierRecord, db, deliveredAt, otherShipperLateTrips, pickedUpTrip } from './carrier-history.helpers';

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

const setLimit = (client: Awaited<ReturnType<typeof asUser>>, carrierId: string, value: unknown) =>
  client.patch(`/carriers/${carrierId}`, { monthlyShipmentLimit: value });

test.describe('Monthly shipment total per carrier', () => {
  test('is set on the carrier master with validation; empty means no limit; the carrier never sees it', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    for (const bad of [0, -3, 2.5, 'abc', 1_000_000]) {
      const res = await setLimit(anita, c0.id, bad);
      expect(res.status(), String(bad)).toBe(400);
      expect((await res.json()).error.fields.monthlyShipmentLimit).toContain('between 1 and 100000');
    }
    const ok = await setLimit(anita, c0.id, '40');
    expect(ok.status(), await ok.text()).toBe(200);
    expect((await ok.json()).carrier.monthlyShipmentLimit).toBe(40);
    expect((await (await setLimit(anita, c0.id, '')).json()).carrier.monthlyShipmentLimit).toBeNull();
    const carrier = await asUser(request, USERS.carrier);
    expect(JSON.stringify(await (await carrier.get('/loads')).json())).not.toContain('monthlyShipmentLimit');
  });

  test('capacity left: the total counts the month, cancelled shipments are not counted, a full carrier is not offered', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const own = await ownLane(anita, 2);
    const [c0, c1] = own.carriers;
    expect((await setLimit(anita, c0.id, 2)).status()).toBe(200);
    const book = (id: string) => bookMode(anita, r, 'CONTRACT', { ...own.booking, carrierIds: [id] });

    let rec = await carrierRecord(anita, own.booking, tomorrow(), c0.id);
    expect(rec.carrier?.capacity).toMatchObject({ source: 'TOTAL', committed: 2, allocated: 0, remaining: 2, full: false, route: null, monthly: { remaining: 2 } });
    expect(rec.carrier?.capacity?.from).toBe(`${tomorrow().slice(0, 7)}-01`);
    expect((await carrierRecord(anita, own.booking, tomorrow(), c1.id)).carrier?.capacity).toBeNull(); // no limit: offered as before

    const t1 = await book(c0.id);
    const t2 = await book(c0.id);
    const t3 = await book(c0.id);
    expect((await carrierAccepts(request, t1.number, c0.id)).status()).toBe(200);
    expect((await carrierAccepts(request, t2.number, c0.id)).status()).toBe(200);
    // The third would pass the monthly total: refused, nothing awarded.
    const over = await carrierAccepts(request, t3.number, c0.id);
    expect(over.status()).toBe(409);
    const overBody = (await over.json()).error;
    expect(overBody.code).toBe('CAPACITY_FULL');
    expect(overBody.message).toContain('monthly total with this shipper (2 of 2 this month)');

    rec = await carrierRecord(anita, own.booking, tomorrow(), c0.id);
    expect(rec.carrier).toBeUndefined();
    expect(rec.full).toBe(true);
    const refused = await anita.post('/bookings', { ...own.booking, pickupDate: tomorrow(), reportingAt: reportAt(), sourcingMode: 'CONTRACT', carrierIds: [c0.id] });
    expect(refused.status()).toBe(400);
    expect(JSON.stringify(await refused.json())).toContain('monthly shipment limit');

    // A day in another month starts again from the full total (months are counted by pickup date, India time).
    const farDay = inDays(45);
    expect(farDay.slice(0, 7)).not.toBe(tomorrow().slice(0, 7));
    rec = await carrierRecord(anita, own.booking, farDay, c0.id);
    expect(rec.carrier?.capacity).toMatchObject({ allocated: 0, remaining: 2, from: `${farDay.slice(0, 7)}-01` });

    // Cancelling an awarded shipment gives the room back.
    expect((await anita.post(`/trips/${t1.id}/cancel`, { reason: 'ORDER_CANCELLED', note: 'Buyer postponed' })).status()).toBe(200);
    rec = await carrierRecord(anita, own.booking, tomorrow(), c0.id);
    expect(rec.carrier?.capacity).toMatchObject({ allocated: 1, remaining: 1, full: false });
  });

  test('with a lane commitment too, the one with less room left is the headline and both are returned', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    const city = own.lane.destination as string;
    const made = await anita.post('/capacity-commitments', {
      carrierId: c0.id, origin: 'Madurai', destination: city, truckType: '19ft', unit: 'SHIPMENTS', period: 'MONTHLY',
      minQty: 0, maxQty: 5, validFrom: today(), validTo: inDays(60), allowExtra: false,
    });
    expect(made.status(), await made.text()).toBe(201);

    expect((await setLimit(anita, c0.id, 3)).status()).toBe(200);
    let cap = (await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.capacity;
    expect(cap).toMatchObject({ source: 'TOTAL', remaining: 3, committed: 3, monthly: { remaining: 3 }, route: { remaining: 5, committed: 5 } });

    expect((await setLimit(anita, c0.id, 8)).status()).toBe(200);
    cap = (await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.capacity;
    expect(cap).toMatchObject({ source: 'ROUTE', remaining: 5, committed: 5, monthly: { remaining: 8 }, route: { remaining: 5 } });
  });
});

test.describe('Capacity at award', () => {
  test('two parallel accepts for the last slot: exactly one is awarded, the other gets the monthly-total refusal', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    expect((await setLimit(anita, c0.id, 1)).status()).toBe(200);
    const a = await bookMode(anita, r, 'CONTRACT', { ...own.booking, carrierIds: [c0.id] });
    const b = await bookMode(anita, r, 'CONTRACT', { ...own.booking, carrierIds: [c0.id] });
    const res = await Promise.all([carrierAccepts(request, a.number, c0.id), carrierAccepts(request, b.number, c0.id)]);
    expect(res.map((x) => x.status()).sort()).toEqual([200, 409]);
    const refused = await (res[0].status() === 409 ? res[0] : res[1]).json();
    expect(refused.error.code).toBe('CAPACITY_FULL');
    expect(refused.error.message).toContain('monthly total with this shipper (1 of 1 this month)');
  });

  test('a route commitment refusal names the lane limit, not the monthly total', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    const made = await anita.post('/capacity-commitments', {
      carrierId: c0.id, origin: 'Madurai', destination: own.lane.destination as string, truckType: '19ft', unit: 'SHIPMENTS', period: 'MONTHLY',
      minQty: 0, maxQty: 1, validFrom: today(), validTo: inDays(60), allowExtra: false,
    });
    expect(made.status(), await made.text()).toBe(201);
    expect((await setLimit(anita, c0.id, 9)).status()).toBe(200);
    const a = await bookMode(anita, r, 'CONTRACT', { ...own.booking, carrierIds: [c0.id] });
    const b = await bookMode(anita, r, 'CONTRACT', { ...own.booking, carrierIds: [c0.id] });
    expect((await carrierAccepts(request, a.number, c0.id)).status()).toBe(200);
    const over = await carrierAccepts(request, b.number, c0.id);
    expect(over.status()).toBe(409);
    const msg = (await over.json()).error.message as string;
    expect(msg).toContain('monthly commitment for this lane and vehicle (1 of 1 this month)');
    expect(msg).not.toContain('monthly total');
  });

  test('open offers are counted in the note on the monthly total, and not in what is used', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    expect((await setLimit(anita, c0.id, 5)).status()).toBe(200);
    await bookMode(anita, r, 'CONTRACT', { ...own.booking, carrierIds: [c0.id] });
    await bookMode(anita, r, 'CONTRACT', { ...own.booking, carrierIds: [c0.id] });
    const cap = (await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.capacity;
    expect(cap).toMatchObject({ allocated: 0, remaining: 5, monthly: { openOffers: 2 } });
    // The Capacity tab reads the same figures.
    const totals = (await (await anita.get('/capacity-commitments/monthly-totals')).json()).totals as { carrierId: string; committed: number; remaining: number; openOffers: number }[];
    expect(totals.find((t) => t.carrierId === c0.id)).toMatchObject({ committed: 5, remaining: 5, openOffers: 2 });
  });
});

test.describe('Carrier warnings on the booking form', () => {
  test('shown only past their threshold, from this shipper\'s own shipments, and never another shipper\'s', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 2);
    const [c0, c1] = own.carriers;

    // A carrier with no shipments with this shipper is new.
    expect((await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.history).toMatchObject({ shipments: 0, warnings: [] });

    // One late pickup (truck due 5 hours ago, reached now) and one on time: below the threshold of 2.
    await pickedUpTrip(request, anita, own, c0.id, 5);
    await pickedUpTrip(request, anita, own, c0.id, -5);
    expect((await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.history).toMatchObject({ shipments: 2, warnings: [] });

    // Within the 30 minute grace is not late: the third arrived 10 minutes after the due time.
    await pickedUpTrip(request, anita, own, c0.id, 10 / 60);
    expect((await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.history?.warnings).toEqual([]);

    // Another shipper's late pickups and late deliveries for the same carrier are invisible here.
    await otherShipperLateTrips(c0.id, 4);
    expect((await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.history).toMatchObject({ shipments: 3, warnings: [] });

    // The second late pickup crosses the threshold: 2 of the last 4 measured pickups... of the last 5 at most.
    await pickedUpTrip(request, anita, own, c0.id, 3);
    const h = (await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.history;
    expect(h?.shipments).toBe(4);
    expect(h?.warnings).toEqual([{ code: 'LATE_PICKUP', text: 'Late to pickup on 2 of the last 4 shipments' }]);

    // The spare carrier of the same lane is unaffected: its record is its own.
    expect((await carrierRecord(anita, own.booking, tomorrow(), c1.id)).carrier?.history).toMatchObject({ shipments: 0, warnings: [] });
  });

  test('only the last 180 days are read: older shipments neither count nor warn', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    const t1 = await pickedUpTrip(request, anita, own, c0.id, 5);
    const t2 = await pickedUpTrip(request, anita, own, c0.id, 5);
    expect((await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.history?.warnings.map((w) => w.code)).toEqual(['LATE_PICKUP']);
    for (const t of [t1, t2])
      db(`const old = new Date(Date.now() - 200 * 86400000); await p.trip.update({ where: { id: '${t.id}' }, data: { awardedAt: old, reportingAt: old } }); await p.auditLog.updateMany({ where: { tripId: '${t.id}', action: 'TRACK_REACHED_PICKUP' }, data: { createdAt: old } });`);
    expect((await carrierRecord(anita, own.booking, tomorrow(), c0.id)).carrier?.history).toMatchObject({ shipments: 0, warnings: [] });
  });

  test('declined or expired offers, and claims, each warn at their own threshold', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const own = await ownLane(anita, 2);
    const [, c1] = own.carriers;
    const offer = () => bookMode(anita, r, 'CONTRACT', { ...own.booking, carrierIds: [c1.id] });

    for (let i = 0; i < 2; i++) expect((await carrierPasses(request, (await offer()).number, c1.id, 'No truck')).status()).toBe(200);
    expect((await carrierRecord(anita, own.booking, tomorrow(), c1.id)).carrier?.history?.warnings).toEqual([]); // 2 of 6 is below 3
    expect((await carrierPasses(request, (await offer()).number, c1.id, 'No driver')).status()).toBe(200);
    expect((await carrierRecord(anita, own.booking, tomorrow(), c1.id)).carrier?.history?.warnings).toEqual([
      { code: 'OFFERS_MISSED', text: 'Declined 3 of the last 3 offers' },
    ]);

    // One damage claim on this shipper's own shipment is enough; most serious first.
    const t = await pickedUpTrip(request, anita, own, own.carriers[0].id, -5);
    db(`await p.claim.create({ data: { tripId: '${t.id}', kind: 'DAMAGE', qty: 1, unitValue: 100, amount: 100, description: 'Crushed carton', raisedById: 'e2e' } });`);
    const first = (await carrierRecord(anita, own.booking, tomorrow(), own.carriers[0].id)).carrier?.history;
    expect(first?.warnings).toEqual([{ code: 'CLAIMS', text: '1 damage claim in the last 90 days' }]);
  });
});

test.describe('On-time and the suggested carrier come from this shipper\'s own trips', () => {
  test('on-time is own deliveries against the promised ETA, with the sample; no deliveries says so', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 2);
    const [c0, c1] = own.carriers;
    const rec = async (id: string) => (await carrierRecord(anita, own.booking, tomorrow(), id)).carrier!;

    expect(await rec(c0.id)).toMatchObject({ onTimePct: null, onTimeText: 'No history with you yet' });

    // Another shipper's late deliveries for the same carrier are not this shipper's record.
    await otherShipperLateTrips(c0.id, 3);
    expect(await rec(c0.id)).toMatchObject({ onTimePct: null, onTimeText: 'No history with you yet' });

    // Four of five delivered by the promised ETA (one 3 hours late): 80 percent, with the sample.
    for (const late of [-1, -2, 0, -4, 3]) deliveredAt((await pickedUpTrip(request, anita, own, c0.id, -5)).id, late);
    expect(await rec(c0.id)).toMatchObject({ onTimePct: 80, onTimeText: '80% on time (4 of 5)' });
    expect((await rec(c0.id)).history?.warnings).toEqual([]); // one late delivery is below the threshold
    expect(await rec(c1.id)).toMatchObject({ onTimePct: null, onTimeText: 'No history with you yet' });
  });

  test('a carrier with warnings is not suggested over a clean one unless much cheaper, and the reason says so', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 2);
    const [c0, c1] = own.carriers; // c0 is the cheapest (19,000), c1 is 19,500
    const list = async () => (await carrierRecord(anita, own.booking, tomorrow(), c0.id)).info.contract.carriers;

    // No warnings anywhere: the cheapest is suggested.
    let rows = await list();
    expect(rows.find((c) => c.recommended)).toMatchObject({ id: c0.id, reason: 'Cheapest with no issues on record' });

    // A damage claim on the cheapest: it has a warning and is only 2.6 percent cheaper, so the clean one is suggested.
    const t = await pickedUpTrip(request, anita, own, c0.id, -5);
    db(`await p.claim.create({ data: { tripId: '${t.id}', kind: 'DAMAGE', qty: 1, unitValue: 100, amount: 100, description: 'Crushed carton', raisedById: 'e2e' } });`);
    rows = await list();
    expect(rows.filter((c) => c.recommended)).toHaveLength(1);
    expect(rows.find((c) => c.recommended)).toMatchObject({ id: c1.id, reason: 'Cheapest with no issues on record' });
    expect(rows.find((c) => c.id === c0.id)!.history?.warnings).toHaveLength(1);

    // More than 15 percent cheaper: suggested again, and the reason names the warning.
    const put = await anita.put(`/rate-cards/${c0.id}`, { lines: [{ origin: 'Madurai', destination: own.lane.destination, truckType: '19ft', rate: 15000, transitDays: 1 }] });
    expect(put.status(), await put.text()).toBe(200);
    rows = await list();
    const pick = rows.find((c) => c.recommended)!;
    expect(pick.id).toBe(c0.id);
    expect(pick.reason).toMatch(/^Much cheaper \(23% below .+\), but it has warnings$/);
  });
});

test.describe('The chat booking card', () => {
  test('lists room left and the most serious warning beside each carrier, in one short line each', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 2);
    const [c0, c1] = own.carriers;
    expect((await setLimit(anita, c0.id, 10)).status()).toBe(200);
    await pickedUpTrip(request, anita, own, c0.id, 4);
    await pickedUpTrip(request, anita, own, c0.id, 3);

    const addresses = (await (await anita.get('/addresses')).json()).addresses as { id: string; name: string; city: string }[];
    const label = (id: unknown) => {
      const a = addresses.find((x) => x.id === id)!;
      return `${a.name}, ${a.city}`;
    };
    const body = await (
      await anita.post('/assistant/guide/booking', {
        values: {
          pickup: label(own.booking.pickupAddressId), drop: label(own.booking.dropAddressId), pickupDate: tomorrow(), reportingAt: reportAt(),
          truckType: '19ft', material: 'Rice bags', packageQty: '10', packageUnit: 'Cartons', weight: '7', weightUnit: 'tonnes',
          sourcingMode: 'Contract - one carrier at its contract rate',
        },
      })
    ).json();
    const options = body.action.select.options as { id: string; left?: string; note?: string; warn?: boolean }[];
    const o0 = options.find((o) => o.id === c0.id)!;
    expect(o0.left).toBe('8 of 10 left this month');
    expect(o0).toMatchObject({ warn: true, note: 'Late to pickup on 2 of the last 2 shipments' });
    const o1 = options.find((o) => o.id === c1.id)!;
    expect(o1.left).toBeUndefined();
    expect(o1).toMatchObject({ warn: false, note: 'No history with you yet' });
  });
});
