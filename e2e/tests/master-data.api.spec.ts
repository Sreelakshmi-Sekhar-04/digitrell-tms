import { expect, test } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { book, bookMode, ownLane, refs, sourcingLane, tomorrow, reportAt } from './trips.helpers';

/** No rate, invoice or total in any spec comes to this, so finding it in a carrier's view means the budget leaked. */
const BUDGET = 7391846;
const mobile = () => `9${Math.floor(100000000 + Math.random() * 899999999)}`;

test.describe('Carrier master API', () => {
  test('add a carrier with contact details; bad GSTIN and PAN are caught; edit it', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const bad = await anita.post('/carriers', { name: `Annamalai Logistics ${uniq()}`, phone: mobile(), gstin: '33ABC', pan: '123', email: 'nope' });
    expect(bad.status()).toBe(400);
    const { fields } = (await bad.json()).error;
    expect(fields.gstin).toContain('15-character GSTIN');
    expect(fields.pan).toContain('10-character PAN');
    expect(fields.email).toBeTruthy();

    const name = `Annamalai Logistics ${uniq()}`;
    const res = await anita.post('/carriers', {
      name, phone: mobile(), contactName: 'Senthil K', contactPhone: '094440 12345', email: 'Ops@Annamalai.test', city: 'Madurai', gstin: '33aabca1234f1z5', pan: 'aabca1234f',
    });
    expect(res.status(), await res.text()).toBe(201);
    const { carrier, alreadyOnDigitRell } = await res.json();
    expect(alreadyOnDigitRell).toBe(false);
    expect(carrier).toMatchObject({
      name, status: 'INVITED', contactName: 'Senthil K', contactPhone: '+919444012345', email: 'ops@annamalai.test', city: 'Madurai',
      gstin: '33AABCA1234F1Z5', pan: 'AABCA1234F', isActive: true, approvedLanes: 0, rateCard: null, canEditIdentity: true,
    });

    const edit = await anita.patch(`/carriers/${carrier.id}`, { name: `${name} Pvt Ltd`, notes: 'Good on south lanes' });
    expect(edit.status()).toBe(200);
    expect((await edit.json()).carrier).toMatchObject({ name: `${name} Pvt Ltd`, notes: 'Good on south lanes' });
    expect((await (await anita.get('/carriers')).json()).carriers.map((c: { id: string }) => c.id)).toContain(carrier.id);
  });

  test('a carrier already on DigitRell joins the list as is; its name stays the carrier’s', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    // Anita's carrier, not yet in Meera's list.
    const own = (await (await anita.post('/carriers', { name: `Thamirabarani Roadways ${uniq()}`, phone: mobile() })).json()).carrier;
    expect((await (await meera.get('/carriers')).json()).carriers.map((c: { id: string }) => c.id)).not.toContain(own.id);

    const res = await meera.post('/carriers', { name: own.name.toUpperCase(), phone: own.phone, contactName: 'Meera’s contact' });
    expect(res.status()).toBe(201);
    const body = await res.json();
    expect(body.alreadyOnDigitRell).toBe(true);
    expect(body.carrier).toMatchObject({ id: own.id, name: own.name, contactName: 'Meera’s contact', canEditIdentity: false });
    // Contact details are per shipper: Anita's record is untouched.
    expect((await (await anita.get(`/carriers/${own.id}`)).json()).carrier.contactName).toBeNull();
    // Two shippers list it now, so neither can rename it.
    const rename = await anita.patch(`/carriers/${own.id}`, { name: 'Renamed' });
    expect(rename.status()).toBe(400);
    expect((await rename.json()).error.fields.name).toContain('cannot be changed');
    // Adding it again is a duplicate.
    expect((await meera.post('/carriers', { name: own.name, phone: own.phone })).status()).toBe(409);
  });

  test('a carrier on an active lane cannot be set "not in use"; a booking executive cannot change carriers', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const karthik = await asUser(request, USERS.shipperExec);
    const r = await refs(anita);
    const res = await anita.patch(`/carriers/${r.kaveri}`, { isActive: false });
    expect(res.status()).toBe(400);
    expect((await res.json()).error.fields.isActive).toContain('active lane');
    expect((await karthik.patch(`/carriers/${r.kaveri}`, { notes: 'x' })).status()).toBe(403);
    expect((await karthik.get('/carriers')).status()).toBe(200);
  });
});

test.describe('Rate cards API', () => {
  test('create, read, update and delete a rate card; validation per line', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const carrier = (await (await anita.post('/carriers', { name: `Vaigai Freight ${uniq()}`, phone: mobile() })).json()).carrier;

    const empty = await anita.put(`/rate-cards/${carrier.id}`, { lines: [] });
    expect(empty.status()).toBe(400);
    expect((await empty.json()).error.fields.lines).toContain('at least one rate');

    const bad = await anita.put(`/rate-cards/${carrier.id}`, {
      validFrom: '2026-12-31', validTo: '2026-01-01',
      lines: [
        { origin: 'Madurai', destination: 'madurai', truckType: '22ft container', rate: 0 },
        { origin: 'Madurai', destination: 'Trichy', truckType: '99ft', rate: 9000, transitDays: 40 },
        { origin: 'Madurai', destination: 'Salem', truckType: '19ft', rate: 9000 },
        { origin: 'madurai', destination: 'SALEM', truckType: '19ft', rate: 9500 },
      ],
    });
    expect(bad.status()).toBe(400);
    const f = (await bad.json()).error.fields;
    expect(f.validTo).toContain('on or after');
    expect(f['lines.0.destination']).toContain('must differ');
    expect(f['lines.0.rate']).toBeTruthy();
    expect(f['lines.1.truckType']).toBeTruthy();
    expect(f['lines.1.transitDays']).toContain('between 1 and 15');
    expect(f['lines.3.destination']).toContain('Same lane and truck type as rate 3');

    const created = await anita.put(`/rate-cards/${carrier.id}`, {
      notes: 'Includes loading',
      lines: [
        { origin: 'madurai', destination: 'trichy', truckType: '19ft', rate: '9,000', transitDays: 1 },
        { origin: 'Madurai', destination: 'Salem', truckType: '22ft container', rate: 14500, detentionPerDay: 800 },
      ],
    });
    expect(created.status(), await created.text()).toBe(201);
    const card = (await created.json()).rateCard;
    expect(card).toMatchObject({ carrier: { id: carrier.id }, validity: 'CURRENT', notes: 'Includes loading' });
    expect(card.lines).toEqual([
      expect.objectContaining({ origin: 'Madurai', destination: 'Salem', truckType: '22ft container', rate: 14500, detentionPerDay: 800, transitDays: null }),
      expect.objectContaining({ origin: 'Madurai', destination: 'Trichy', truckType: '19ft', rate: 9000, detentionPerDay: null, transitDays: 1 }),
    ]);
    expect((await (await anita.get(`/carriers/${carrier.id}`)).json()).carrier.rateCard).toEqual({ rates: 2, validTo: null, daysToExpiry: null, expiringSoon: false });

    const updated = await anita.put(`/rate-cards/${carrier.id}`, { validTo: '2099-03-31', lines: [{ origin: 'Madurai', destination: 'Trichy', truckType: '19ft', rate: 9400 }] });
    expect(updated.status()).toBe(200);
    expect((await updated.json()).rateCard).toMatchObject({ validTo: '2099-03-31', lines: [expect.objectContaining({ rate: 9400 })] });
    expect((await (await anita.get(`/rate-cards/${carrier.id}`)).json()).rateCard.lines).toHaveLength(1);

    expect((await anita.delete(`/rate-cards/${carrier.id}`)).status()).toBe(204);
    expect((await (await anita.get(`/rate-cards/${carrier.id}`)).json()).rateCard).toBeNull();
  });

  test("rate cards are private to the shipper; only the logistics head changes them", async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const karthik = await asUser(request, USERS.shipperExec);
    const r = await refs(anita);
    const line = { origin: 'Kochi', destination: 'Coimbatore', truckType: '19ft', rate: 1 };
    // NorthStar isn't in Meera's carrier list.
    expect((await meera.put(`/rate-cards/${r.northstar}`, { lines: [line] })).status()).toBe(404);
    expect((await meera.get(`/rate-cards/${r.northstar}`)).status()).toBe(404);
    expect((await (await meera.get('/rate-cards')).json()).rateCards.map((c: { carrier: { name: string } }) => c.carrier.name)).not.toContain('NorthStar Logistics');
    expect((await karthik.put(`/rate-cards/${r.northstar}`, { lines: [line] })).status()).toBe(403);
    const seeded = (await (await karthik.get(`/rate-cards/${r.northstar}`)).json()).rateCard;
    expect(seeded.lines.find((l: { destination: string }) => l.destination === 'Bengaluru').rate).toBe(45200);
  });
});

test.describe('Contract rates drive the booking', () => {
  test('lane info lists carriers on contract lowest first; expired cards, carriers without a line and invited carriers are left out', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar, r.deccan, r.sai], contract: [{ carrierId: r.northstar, rate: 21000 }, { carrierId: r.deccan, rate: 19500 }] });
    const expired = { validFrom: '2020-01-01', validTo: '2020-12-31', lines: [{ origin: 'Madurai', destination: lane.city, truckType: '22ft container', rate: 15000 }] };
    try {
      expect((await anita.put(`/rate-cards/${r.sai}`, expired)).status()).toBe(201); // expired card: never offered
      const info = await (await anita.get(`/bookings/lane-info?${lane.query()}`)).json();
      expect(info.lane).toMatchObject({ id: lane.lane.id });
      expect(info.lane).not.toHaveProperty('awardRule');
      expect(info).not.toHaveProperty('lastBudget');
      expect(info.contract.carriers.map((x: { name: string; rate: number }) => [x.name, x.rate])).toEqual([['Deccan Freight Carriers', 19500], ['NorthStar Logistics', 21000]]);
      expect(info.broadcast).toMatchObject({ count: 4, contractCount: 2 }); // Kaveri and Sai Ganesh can still quote

      // Changing a rate card changes the list on the next look.
      const cheaper = await sourcingLane(anita, { laneCarriers: [r.northstar], contract: [{ carrierId: r.northstar, rate: 18000 }] });
      try {
        const next = await (await anita.get(`/bookings/lane-info?${cheaper.query()}`)).json();
        expect(next.contract.carriers.map((x: { name: string; rate: number }) => [x.name, x.rate])).toEqual([['NorthStar Logistics', 18000]]);
        const none = await (await anita.get(`/bookings/lane-info?${new URLSearchParams({ ...Object.fromEntries(cheaper.query()), truckType: '22ft container' })}`)).json();
        expect(none).toMatchObject({ ready: true, lane: null, contract: { carriers: [] }, noContractRate: true });
      } finally {
        await cheaper.restore();
      }
    } finally {
      await lane.restore();
      await anita.delete(`/rate-cards/${r.sai}`);
    }
  });

  test('a budget is optional: stored for the shipper on a CONTRACT or BROADCAST booking, validated, never shown to carriers', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const vijay = await asUser(request, USERS.carrier);
    const r = await refs(anita);
    const trip = await bookMode(anita, r, 'CONTRACT', { carrierIds: [r.kaveri], budget: BUDGET });
    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.budget).toBe(BUDGET);
    const carrierView = JSON.stringify(await (await vijay.get(`/carrier/loads/${trip.id}`)).json()) + JSON.stringify(await (await vijay.get('/carrier/loads')).json());
    expect(carrierView).not.toMatch(/budget|overBudget/i);
    // Plain, Indian-grouped and thousands-grouped forms of the value.
    expect(carrierView).not.toMatch(/7391846|73,91,846|7,391,846/);
    const body = { pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft MXL', materials: [{ name: 'x', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 5, sourcingMode: 'BROADCAST' };
    const bad = await anita.post('/bookings/preview', { ...body, budget: -10 });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.fields).toHaveProperty('budget');
    const ok = await anita.post('/bookings/preview', { ...body, budget: 50000 });
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toMatchObject({ budget: 50000 });
  });

  test('the seeded Pune → Hyderabad lane offers Kaveri first at its agreed rate', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const body = { pickupAddressId: r.chakan, dropAddressId: r.medchal, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft SXL', materials: [{ name: 'Snacks', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 8 };
    const ok = await (await anita.post('/bookings/preview', body)).json();
    expect(ok.carriers.map((c: { name: string; rate: number }) => [c.name, c.rate])).toEqual([['Kaveri Roadlines', 38500], ['NorthStar Logistics', 39000]]);
    expect(ok.lane).not.toHaveProperty('awardRule');
  });
});
