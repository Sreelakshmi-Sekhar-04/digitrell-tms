import { expect, test } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, apiLogin, asUser } from './helpers';
import { PRIYA, assignedTrip } from './lr.helpers';
import { awardedTrip, integration, refs, shipperHead } from './trips.helpers';

const getTrip = async (c: Awaited<ReturnType<typeof shipperHead>>, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;

// Postponed: LR is carrier-generated; shipper LR flow not in scope
test.describe.skip('Shipper LR API: issue, reissue, view', () => {
  test('before a truck is assigned: issuing is WRONG_STATE', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    expect((await getTrip(anita, trip.id)).lr).toEqual({ seriesSet: true, canIssue: true });
    const res = await anita.post(`/trips/${trip.id}/lr`, {});
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe('WRONG_STATE');
    expect((await anita.post(`/trips/${trip.id}/lr/reissue`, { reason: 'x' })).status()).toBe(409);
  });

  test('issue: next step "Issue the LR", e-way bill checked, number from the shipper series, Ready for pickup, carrier sees it', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    let t = await getTrip(anita, trip.id);
    expect(t).toMatchObject({ status: 'TRUCK_CONFIRMED', nextStep: 'Issue the LR', lr: { seriesSet: true, canIssue: true } });

    for (const bad of ['12345', 'ABCDEFGHIJKL', '1234567890123']) {
      const res = await anita.post(`/trips/${trip.id}/lr`, { ewayBill: bad });
      expect(res.status(), bad).toBe(400);
      expect((await res.json()).error.fields.ewayBill, bad).toContain('12 digits');
    }
    expect((await getTrip(anita, trip.id)).status).toBe('TRUCK_CONFIRMED'); // refusals issued nothing

    const res = await anita.post(`/trips/${trip.id}/lr`, { ewayBill: '3310 1234 5678' });
    expect(res.status(), await res.text()).toBe(200);
    const { ok, lrNumber } = await res.json();
    expect(ok).toBe(true);
    expect(lrNumber).toMatch(/^SFL-\d{6}$/);
    const again = await anita.post(`/trips/${trip.id}/lr`, {});
    expect(again.status()).toBe(409);
    expect((await again.json()).error.code).toBe('WRONG_STATE');

    t = await getTrip(anita, trip.id);
    expect(t.status).toBe('READY_FOR_PICKUP');
    expect(t.documents.map((x: { kind: string; number: string }) => [x.kind, x.number])).toEqual(expect.arrayContaining([['LR', lrNumber], ['EWAY_BILL', '331012345678']]));
    const vijay = await asUser(request, USERS.carrier);
    const d = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(d).toMatchObject({ panel: 'ready', label: 'Ready for pickup' });
    expect(d.execution.lr).toMatchObject({ number: lrNumber, ewayBill: '331012345678' });
  });

  test('e-way bill is optional; a booking executive can issue; the LR page is HTML for the shipper only', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const karthik = await asUser(request, USERS.shipperExec);
    const res = await karthik.post(`/trips/${trip.id}/lr`, {});
    expect(res.status(), await res.text()).toBe(200);
    const { lrNumber } = await res.json();
    const t = await getTrip(anita, trip.id);
    expect(t.status).toBe('READY_FOR_PICKUP');
    expect(t.documents.filter((x: { kind: string }) => x.kind === 'EWAY_BILL')).toEqual([]);

    const token = await apiLogin(request, USERS.shipperHead);
    const html = await request.get(`${API_URL}/trips/${trip.id}/lr`, { headers: { Authorization: `Bearer ${token}` } });
    expect(html.status()).toBe(200);
    expect(html.headers()['content-type']).toContain('text/html');
    expect(await html.text()).toContain(lrNumber);
    const meera = await apiLogin(request, USERS.otherShipper);
    expect((await request.get(`${API_URL}/trips/${trip.id}/lr`, { headers: { Authorization: `Bearer ${meera}` } })).status()).toBe(404);
    expect((await (await asUser(request, USERS.otherShipper)).post(`/trips/${trip.id}/lr`, {})).status()).toBe(404);
  });

  test('reissue: reason required, e-way bill checked, new number, old voided and never reused, refused once in transit', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const first = (await (await anita.post(`/trips/${trip.id}/lr`, {})).json()).lrNumber as string;

    const noReason = await anita.post(`/trips/${trip.id}/lr/reissue`, {});
    expect(noReason.status()).toBe(400);
    expect((await noReason.json()).error.fields.reason).toBeTruthy();
    const badEway = await anita.post(`/trips/${trip.id}/lr/reissue`, { reason: 'Wrong consignee', ewayBill: '1' });
    expect(badEway.status()).toBe(400);
    expect((await badEway.json()).error.fields.ewayBill).toContain('12 digits');

    const res = await anita.post(`/trips/${trip.id}/lr/reissue`, { reason: 'Wrong consignee name', ewayBill: '331099998888' });
    expect(res.status(), await res.text()).toBe(200);
    const second = (await res.json()).lrNumber as string;
    expect(second).not.toBe(first);
    expect(Number(second.slice(4))).toBeGreaterThan(Number(first.slice(4)));
    const docs = (await getTrip(anita, trip.id)).documents.map((x: { number: string }) => x.number);
    expect(docs).toContain(second);
    expect(docs).not.toContain(first);
    const vijay = await asUser(request, USERS.carrier);
    expect((await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.execution.lr).toMatchObject({ number: second, ewayBill: '331099998888' });

    await integration.event(request, trip.number, 'LOADED', { eta: new Date(Date.now() + 86400_000).toISOString() });
    const late = await anita.post(`/trips/${trip.id}/lr/reissue`, { reason: 'Too late' });
    expect(late.status()).toBe(409);
    expect((await late.json()).error.code).toBe('WRONG_STATE');
  });

  test('reissue needs an LR first', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    expect((await anita.post(`/trips/${trip.id}/lr/reissue`, { reason: 'x' })).status()).toBe(409);
  });

  test('approver role cannot issue or reissue (403) and sees lr.canIssue false', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const priya = await asUser(request, PRIYA);
    expect((await priya.post(`/trips/${trip.id}/lr`, {})).status()).toBe(403);
    expect((await priya.post(`/trips/${trip.id}/lr/reissue`, { reason: 'x' })).status()).toBe(403);
    expect((await getTrip(priya, trip.id)).lr.canIssue).toBe(false);
    expect((await getTrip(anita, trip.id)).status).toBe('TRUCK_CONFIRMED');
  });

  test('accounts role cannot issue or reissue (403)', async ({ request }) => {
    // The role gate runs before the trip lookup, so the demo company's accounts user is refused with 403 on any trip id.
    const accounts = await asUser(request, USERS.demoAccounts);
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const res = await accounts.post(`/trips/${trip.id}/lr`, {});
    expect(res.status()).toBe(403);
    expect((await anita.get(`/trips/${trip.id}`).then((r) => r.json())).trip.status).toBe('TRUCK_CONFIRMED');
  });

  test('no LR series: issuing is 409 NO_LR_SERIES', async ({ request }) => {
    // Every seeded shipper has a series and there is no API to remove one, so this runs only where a company lacks one.
    let found = false;
    for (const u of [USERS.shipperHead, USERS.otherShipper, USERS.demoHead]) {
      const c = await asUser(request, u);
      if (!(await (await c.get('/policies/lr-series')).json()).lrSeries) found = true;
    }
    test.skip(!found, 'every seeded shipper has an LR series; no company without one to test against');
    expect(found).toBe(true);
  });
});

// Postponed: LR is carrier-generated; shipper LR flow not in scope
test.describe.skip('Shipper LR series API', () => {
  test('GET shape; PUT is logistics head only and validates the prefix', async ({ request }) => {
    const anita = await shipperHead(request);
    expect((await (await anita.get('/policies/lr-series')).json()).lrSeries).toMatchObject({ prefix: 'SFL', inUse: expect.any(Boolean), nextNumber: expect.any(Number) });
    for (const user of [USERS.shipperExec, PRIYA, USERS.demoAccounts]) {
      const c = await asUser(request, user);
      expect((await c.get('/policies/lr-series')).status()).toBe(200);
      expect((await c.put('/policies/lr-series', { prefix: 'SFL' })).status(), user.email).toBe(403);
    }
    const meera = await asUser(request, USERS.otherShipper);
    for (const bad of ['', 'A', 'ABCDEFG', 'AB-1', 'ab c']) {
      const res = await meera.put('/policies/lr-series', { prefix: bad });
      expect(res.status(), bad).toBe(400);
      expect((await res.json()).error.fields.prefix, bad).toBeTruthy();
    }
  });

  test('prefix is locked once an LR is issued; the same prefix is still accepted; other companies are unaffected', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    expect((await anita.post(`/trips/${trip.id}/lr`, {})).status()).toBe(200);
    const { lrSeries } = await (await anita.get('/policies/lr-series')).json();
    expect(lrSeries.inUse).toBe(true);
    expect(lrSeries.nextNumber).toBeGreaterThan(1);
    const change = await anita.put('/policies/lr-series', { prefix: 'ZZZ' });
    expect(change.status()).toBe(400);
    expect((await change.json()).error.fields.prefix).toContain('never reused');
    const same = await anita.put('/policies/lr-series', { prefix: 'sfl' });
    expect(same.status(), await same.text()).toBe(200);
    expect((await same.json()).lrSeries.prefix).toBe('SFL');
    const meera = await asUser(request, USERS.otherShipper);
    expect((await (await meera.get('/policies/lr-series')).json()).lrSeries.prefix).toBe('CPL');
  });

  test('an unused series prefix can be changed (and is restored)', async ({ request }) => {
    const meera = await asUser(request, USERS.otherShipper);
    const cur = (await (await meera.get('/policies/lr-series')).json()).lrSeries;
    test.skip(!cur || cur.inUse, 'Coastal Paints has already issued LRs, so its prefix is locked');
    try {
      const res = await meera.put('/policies/lr-series', { prefix: 'cx9' });
      expect(res.status(), await res.text()).toBe(200);
      expect((await res.json()).lrSeries).toMatchObject({ prefix: 'CX9', inUse: false });
    } finally {
      await meera.put('/policies/lr-series', { prefix: cur.prefix });
    }
  });
});
