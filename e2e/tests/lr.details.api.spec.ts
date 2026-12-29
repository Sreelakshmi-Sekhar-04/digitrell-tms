import { expect, test } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, apiLogin, asUser } from './helpers';
import { bookPune, carrierAccepts, refs, shipperHead, tomorrow } from './trips.helpers';
import { freshFleet } from './lr.helpers';


test.describe('LR details: invoices, consignment terms and the carrier entries print on the LR', () => {
  test('booking invoice lines and terms are checked, kept, shown to the winning carrier only, and printed', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const materials = [
      { name: 'HDPE granules', packageQty: 40, packageUnit: 'Pallets', weightKg: 8000, invoice: { number: 'SP/26/0871', date: tomorrow(), value: '18,40,000' } },
      { name: 'Masterbatch', packageQty: 20, packageUnit: 'Cartons', weightKg: 420, invoice: { number: 'SP/26/0872', value: 126000 } },
    ];

    // Bad values are refused field by field.
    const bad = await anita.post('/bookings/preview', {
      ...{ pickupAddressId: r.chakan, dropAddressId: r.medchal, truckType: '32ft SXL', weightTonnes: 9, pickupDate: tomorrow(), reportingAt: `${tomorrow()}T09:00` },
      sourcingMode: 'BROADCAST',
      materials: [{ name: 'Granules', packageQty: 4, packageUnit: 'Pallets', weightKg: -2, invoice: { date: 'soon', value: 'lots' } }],
      freightTerms: 'CASH',
      riskType: 'NOBODY',
    });
    expect(bad.status()).toBe(400);
    expect(Object.keys((await bad.json()).error.fields).sort()).toEqual(
      ['freightTerms', 'materials.0.invoiceDate', 'materials.0.invoiceNo', 'materials.0.invoiceValue', 'materials.0.weightKg', 'riskType'].sort(),
    );
    // Line weights may not add up to more than the total.
    const heavy = await anita.post('/bookings/preview', { ...{ pickupAddressId: r.chakan, dropAddressId: r.medchal, truckType: '32ft SXL', pickupDate: tomorrow(), reportingAt: `${tomorrow()}T09:00` }, sourcingMode: 'BROADCAST', materials, weightTonnes: 8 });
    expect(heavy.status()).toBe(400);
    expect((await heavy.json()).error.fields.weightTonnes).toContain('8,420 kg');

    // Terms left out take the policy defaults (To be billed, owner's risk); delivery defaults to door.
    const trip = await bookPune(anita, r, { materials, deliveryType: 'GODOWN', insuranceNote: 'Transit policy 4471', deliveryOrderNo: 'DO-77231' });
    const { trip: t } = await (await anita.get(`/trips/${trip.id}`)).json();
    expect(t.consignment).toEqual({ deliveryType: 'GODOWN', freightTerms: 'TO_BE_BILLED', riskType: 'OWNER', insuranceNote: 'Transit policy 4471' });
    expect(t.materials[0]).toMatchObject({ weightKg: 8000, invoice: { number: 'SP/26/0871', date: tomorrow(), value: 1840000 } });
    expect(t.materials[1].invoice).toEqual({ number: 'SP/26/0872', date: null, value: 126000 });

    // Before the award the offered carrier sees the cargo but not the invoices.
    const vijay = await asUser(request, USERS.carrier);
    const offered = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(offered.materials[0].invoice).toBeNull();
    expect(offered.materials[0].weightKg).toBeNull();

    expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    const won = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(won.materials[0].invoice.number).toBe('SP/26/0871');
    expect(won.execution.consignment.freightTerms).toBe('TO_BE_BILLED');

    // The carrier issues the LR with validity, charged weight, branch and remarks.
    const f = await freshFleet(request);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id })).status()).toBe(200);
    const noEway = await vijay.post(`/carrier/loads/${trip.id}/lr`, { chargedWeightKg: 'heavy' });
    expect(noEway.status()).toBe(400);
    expect(Object.keys((await noEway.json()).error.fields).sort()).toEqual(['chargedWeightKg']);
    // The invoices are over the limit and no e-way bill exists yet: the LR is held (the owner overrides here to test the LR page).
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, { chargedWeightKg: '9,000' })).status()).toBe(409);
    const issued = await vijay.post(`/carrier/loads/${trip.id}/lr`, {
      ewbOverride: { reason: 'LR layout test, e-way bill follows' }, chargedWeightKg: '9,000', branch: 'Pune', remarks: 'Keep dry. Seal no. 000123',
    });
    expect(issued.status(), await issued.text()).toBe(200);
    const { lrNumber } = await issued.json();
    const ready = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(ready.execution.lr).toMatchObject({ number: lrNumber, chargedWeightKg: 9000, branch: 'Pune', remarks: 'Keep dry. Seal no. 000123' });

    const token = await apiLogin(request, USERS.shipperHead);
    const html = await (await request.get(`${API_URL}/trips/${trip.id}/lr`, { headers: { Authorization: `Bearer ${token}` } })).text();
    for (const text of [lrNumber, 'LORRY RECEIPT / CONSIGNMENT NOTE', 'SP/26/0871', '₹18,40,000', '₹19,66,000', '8,420 kg', '9,000 kg (FTL)', 'Delivery order no.', 'DO-77231', 'Godown delivery', 'Transit policy 4471', 'Seal no. 000123', 'Pune', 'To follow']) {
      expect(html, text).toContain(text);
    }
    // Declared total (9 t) differs from the weighed lines (8,420 kg): both are shown, nothing is replaced. One page only.
    expect(html).toContain('Declared: 9,000 kg');
    expect(html.match(/class="page"/g)).toHaveLength(1);
    expect(html).not.toContain('is shown on more than one line');

    // A reissue keeps the entries unless changed; here only the remarks change.
    const again = await vijay.post(`/carrier/loads/${trip.id}/lr/reissue`, { reason: 'Seal changed', remarks: 'Seal no. 000999' });
    expect(again.status(), await again.text()).toBe(200);
    const after = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(after.execution.lr).toMatchObject({ chargedWeightKg: 9000, branch: 'Pune', remarks: 'Seal no. 000999' });
  });

  test('policy LR defaults, lane distance and the carrier terms of carriage', async ({ request }) => {
    const anita = await shipperHead(request);
    const { policy } = await (await anita.get('/policies')).json();
    expect(policy).toMatchObject({ freightTerms: expect.any(String), riskType: expect.any(String) });
    const bad = await anita.put('/policies', { paymentApprovalAbove: policy.paymentApprovalAbove, quoteWindowHours: policy.quoteWindowHours, podRule: policy.podRule, freightTerms: 'FREE' });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.fields).toHaveProperty('freightTerms');

    const { lanes } = await (await anita.get('/lanes')).json();
    const lane = lanes[0];
    const tooFar = await anita.patch(`/lanes/${lane.id}`, { distanceKm: 9000 });
    expect(tooFar.status()).toBe(400);
    const ok = await anita.patch(`/lanes/${lane.id}`, { distanceKm: lane.distanceKm ?? 690 });
    expect(ok.status(), await ok.text()).toBe(200);
    expect((await ok.json()).lane.distanceKm).toBe(lane.distanceKm ?? 690);

    const vijay = await asUser(request, USERS.carrier);
    const { lrSeries } = await (await vijay.get('/carrier/lr-series')).json();
    expect(lrSeries.defaultTerms).toContain('said to contain');
    // Terms can change even once the series is locked.
    const saved = await vijay.put('/carrier/lr-series', { prefix: lrSeries.prefix, terms: 'Goods at owner\'s risk.\n\n  Delivery against LR only.  ' });
    expect(saved.status(), await saved.text()).toBe(200);
    expect((await saved.json()).lrSeries.terms).toBe("Goods at owner's risk.\nDelivery against LR only.");
    const reset = await vijay.put('/carrier/lr-series', { prefix: lrSeries.prefix, terms: lrSeries.terms ?? '' });
    expect(reset.status()).toBe(200);
  });

  test('LR prints a repeated invoice once in the total and flags it; unweighed lines show the declared total as declared', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const materials = [
      { name: 'Granules A', packageQty: 10, packageUnit: 'Pallets', weightKg: 3000, invoice: { number: 'SP/26/0900', value: 100000 } },
      { name: 'Granules B', packageQty: 10, packageUnit: 'Pallets', invoice: { number: 'SP/26/0900', value: 150000 } },
    ];
    const trip = await bookPune(anita, r, { materials });
    expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    const vijay = await asUser(request, USERS.carrier);
    const f = await freshFleet(request);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id })).status()).toBe(200);
    const issued = await vijay.post(`/carrier/loads/${trip.id}/lr`, { ewbOverride: { reason: 'LR layout test, e-way bill follows' } });
    expect(issued.status(), await issued.text()).toBe(200);

    const token = await apiLogin(request, USERS.shipperHead);
    const html = await (await request.get(`${API_URL}/trips/${trip.id}/lr`, { headers: { Authorization: `Bearer ${token}` } })).text();
    expect(html).toContain('SP/26/0900');
    expect(html).toContain('₹1,00,000'); // counted once, at its first stated value
    expect(html).not.toContain('₹2,50,000');
    expect(html).toContain('is shown on more than one line with a different date or value');
    expect(html).toContain('Declared: 9,000 kg'); // one line has no weight: the total is the declared one, not an actual
  });
});
