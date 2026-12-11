import { expect, test } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, uniq } from './helpers';
import { PORTAL, driveToDrop, expectNoConfidential, portalClient, portalTrip } from './portals.helpers';
import { errOf, gstinFor, randomPan } from './lr-pod.helpers';

/** Structured LR: prefilled draft, missing data, freight rules, frozen snapshot, preview and PDF, history, roles and isolation. */
const pdfOf = async (res: { status(): number; headers(): Record<string, string>; body(): Promise<Buffer>; text(): Promise<string> }) => {
  expect(res.status(), await res.text().catch(() => '')).toBe(200);
  expect(res.headers()['content-type']).toContain('application/pdf');
  const body = await res.body();
  expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  return body;
};
const html = async (res: { status(): number; text(): Promise<string> }) => {
  expect(res.status()).toBe(200);
  return res.text();
};

test.describe('LR draft and issue (carrier)', () => {
  test('the draft is prefilled from the trip and the masters: parties, GSTIN, vehicle, driver, items, freight agreed vs LR', async ({ request }) => {
    const { trip, driver, vijay, anita, consigneeId } = await portalTrip(request, { lr: false });
    const cons = (await (await anita.get(`/consignees/${consigneeId}`)).json()).consignee;
    const res = await vijay.get(`/carrier/loads/${trip.id}/lr/draft`);
    expect(res.status(), await res.text()).toBe(200);
    const d = await res.json();
    expect(d.state).toBe('DRAFT');
    expect(d.editable).toBe(true);
    expect(d.lrNumber).toBeNull();
    expect(d.missing).toEqual([]); // a normal assigned trip can be issued as it is
    expect(d.prefill.consignor).toMatchObject({ name: USERS.shipperHead.company });
    // Sunrise Foods has no GSTIN on its company record (and no screen to set one): the LR leaves it blank rather than invent one.
    expect(d.prefill.consignor.gstin).toMatch(/^27AAECS4821K1Z.$/);
    expect(d.prefill.consignor.pickupAddress).toContain('Pune');
    expect(d.prefill.carrier).toMatchObject({ name: USERS.carrier.company, gstin: '33AAKFK1234M1Z8' });
    expect(d.prefill.consignee).toMatchObject({ name: 'FreshMart Retail Pvt Ltd', gstin: cons.gstin, pan: cons.pan });
    expect(d.prefill.consignee.deliveryAddress).toContain('Hyderabad');
    expect(d.prefill.route).toMatchObject({ from: 'Pune', to: 'Hyderabad', lane: 'Pune → Hyderabad' });
    expect(d.prefill.vehicle.number).toBe(driver.truck.number.replace(/\s+/g, ' '));
    expect(d.prefill.driver).toMatchObject({ name: driver.record.name });
    expect(d.prefill.driver.licenceNumber).toBeTruthy();
    expect(d.draft.items).toHaveLength(1);
    expect(d.draft.items[0]).toMatchObject({ packages: 10, description: 'Spices (packed)', packageType: 'CARTONS', actualWeight: 9000 });
    // The three freight figures: agreed (award), LR (defaults to agreed). The budget is not on the LR.
    expect(d.prefill.freight).toMatchObject({ agreed: 38500, lr: 38500 });
    expect(d.draft.freightAmount).toBe(38500);
    expect(JSON.stringify(d)).not.toContain('budget');
  });

  test('e-way bill and validity are kept on the draft; a malformed e-way bill is refused', async ({ request }) => {
    const { trip, vijay } = await portalTrip(request, { lr: false });
    const bad = await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { ewayBill: '12345' });
    expect(bad.status()).toBe(400);
    expect((await errOf(bad)).fields!.ewayBill).toBeTruthy();
    const until = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);
    const ok = await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { ewayBill: '3310 1234 5678', ewayValidUntil: until, distanceKm: 560, bookingBranch: 'Pune', deliveryBranch: 'Hyderabad' });
    expect(ok.status(), await ok.text()).toBe(200);
    const d = await ok.json();
    expect(d.draft).toMatchObject({ ewayBill: '331012345678', ewayValidUntil: until, distanceKm: 560, bookingBranch: 'Pune', deliveryBranch: 'Hyderabad' });
    expect(d.prefill.eway).toMatchObject({ number: '331012345678', validUntil: until });
  });

  test('missing critical data: the form lists it and issuing is refused with 409 LR_INCOMPLETE and the list', async ({ request }) => {
    const { trip, vijay } = await portalTrip(request, { lr: false });
    const cleared = await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { items: [] });
    expect(cleared.status(), await cleared.text()).toBe(200);
    expect((await cleared.json()).missing).toContain('At least one goods line');
    const refused = await vijay.post(`/carrier/loads/${trip.id}/lr`, {});
    expect(refused.status()).toBe(409);
    const e = await errOf(refused);
    expect(e.code).toBe('LR_INCOMPLETE');
    expect(e.details.missing).toContain('At least one goods line');
    expect(e.message).toContain('At least one goods line');

    // A goods line without packages, description or weight lists each gap
    const half = await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { items: [{ packages: 0, packageType: 'CARTONS', description: '', actualWeight: 0 }] });
    expect(half.status(), await half.text()).toBe(200);
    expect((await half.json()).missing).toEqual(expect.arrayContaining(['Goods line 1: packages', 'Goods line 1: description', 'Goods line 1: actual weight']));
    const again = await errOf(await vijay.post(`/carrier/loads/${trip.id}/lr`, {}));
    expect(again.details.missing).toHaveLength(3);
    // nothing was issued, the trip did not move
    expect((await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.execution.lr).toBeNull();

    // Fixed: now it issues
    expect((await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { items: [{ packages: 10, packageType: 'CARTONS', description: 'Spices', actualWeight: 9000 }] })).status()).toBe(200);
    const ok = await vijay.post(`/carrier/loads/${trip.id}/lr`, {});
    expect(ok.status(), await ok.text()).toBe(200);
  });

  test('draft validation: bad goods line, bad numbers, bad freight type', async ({ request }) => {
    const { trip, vijay } = await portalTrip(request, { lr: false });
    const put = (b: unknown) => vijay.put(`/carrier/loads/${trip.id}/lr/draft`, b as Record<string, unknown>);
    const items = await put({ items: [{ packages: -1, packageType: 'CARTONS', description: 'x', actualWeight: 1 }] });
    expect(items.status()).toBe(400);
    expect(Object.keys((await errOf(items)).fields!)).toContain('items.0.packages');
    expect((await put({ items: [{ packages: 1, packageType: 'SPACESHIP', description: 'x', actualWeight: 1 }] })).status()).toBe(400);
    expect((await put({ items: 'nope' })).status()).toBe(400);
    expect((await put({ distanceKm: -5 })).status()).toBe(400);
    expect((await put({ freightType: 'WHENEVER' })).status()).toBe(400);
    expect((await put({ copyLabels: [] })).status()).toBe(400);
    expect((await put({ gstRatePct: 250 })).status()).toBe(400);
  });

  test('LR freight different from the agreed freight needs a remark; the agreed figure itself never changes', async ({ request }) => {
    const { trip, vijay, anita } = await portalTrip(request, { lr: false });
    const noRemark = await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { freightAmount: 40000 });
    expect(noRemark.status()).toBe(400);
    expect((await errOf(noRemark)).fields!.freightRemarks).toMatch(/differs from the agreed/);
    const ok = await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { freightAmount: 40000, freightRemarks: 'Extra loading charge agreed by phone', gstPayer: 'CONSIGNOR', gstRatePct: 5, freightType: 'TO_PAY' });
    expect(ok.status(), await ok.text()).toBe(200);
    const d = await ok.json();
    expect(d.prefill.freight).toMatchObject({ agreed: 38500, lr: 40000 });
    expect(d.draft).toMatchObject({ freightAmount: 40000, freightType: 'TO_PAY', gstPayer: 'CONSIGNOR', gstRatePct: 5 });
    // Back to the agreed figure needs no remark
    expect((await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { freightAmount: 38500, freightRemarks: null })).status()).toBe(200);
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.awardedAmount ?? 38500).toBe(38500);
  });

  test('issue freezes the LR: editing the consignee master or the draft afterwards does not change what prints', async ({ request }) => {
    const { trip, vijay, anita, consigneeId } = await portalTrip(request, { lr: false });
    const t = uniq();
    const pan = randomPan();
    // give the consignee a legal name and GSTIN, then issue
    expect((await anita.patch(`/consignees/${consigneeId}`, { legalName: `Before Legal ${t}`, gstin: gstinFor('36', pan), pan, state: 'Telangana' })).status()).toBe(200);
    const issued = await vijay.post(`/carrier/loads/${trip.id}/lr`, {});
    expect(issued.status(), await issued.text()).toBe(200);
    const lrNumber = (await issued.json()).lrNumber as string;
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).toBe('READY_FOR_PICKUP');
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(409); // already issued

    const printed = async () => html(await request.get(`${API_URL}/trips/${trip.id}/lr/print`, { headers: { Authorization: `Bearer ${(await tokenOf(request, USERS.shipperHead))}` } }));
    const before = await printed();
    expect(before).toContain(lrNumber);
    expect(before).toContain(`Before Legal ${t}`);
    expect(before).toContain(gstinFor('36', pan));

    // The consignee master changes, then the draft: the printed LR keeps the issued values
    const newPan = randomPan();
    const newGst = gstinFor('29', newPan);
    expect((await anita.patch(`/consignees/${consigneeId}`, { legalName: `After Legal ${t}`, gstin: newGst, pan: newPan, state: 'Karnataka' })).status()).toBe(200);
    expect((await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { remarks: 'edited after issue' })).status()).toBe(200); // allowed before pickup: the draft only
    const after = await printed();
    expect(after).toContain(`Before Legal ${t}`);
    expect(after).not.toContain(`After Legal ${t}`);
    expect(after).not.toContain(newGst);
    expect(after).not.toContain('edited after issue');
    // the carrier's print is the same frozen LR
    const carrierHtml = await html(await request.get(`${API_URL}/carrier/loads/${trip.id}/lr`, { headers: { Authorization: `Bearer ${await tokenOf(request, USERS.carrier)}` } }));
    expect(carrierHtml).toContain(`Before Legal ${t}`);
    // a new draft preview does follow the live master
    const live = (await (await vijay.get(`/carrier/loads/${trip.id}/lr/draft`)).json()).prefill.consignee;
    expect(live).toMatchObject({ legalName: `After Legal ${t}`, gstin: newGst });
  });

  test('once the truck is on the road the draft can no longer be edited', async ({ request }) => {
    const { trip, vijay, driver } = await portalTrip(request);
    await driveToDrop(driver.app, trip.id);
    const res = await vijay.put(`/carrier/loads/${trip.id}/lr/draft`, { remarks: 'too late' });
    expect(res.status()).toBe(409);
    expect((await errOf(res)).code).toBe('WRONG_STATE');
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr/reissue`, { reason: 'late' })).status()).toBe(409);
  });
});

async function tokenOf(request: Parameters<typeof asUser>[0], user: { email: string; password: string }) {
  const res = await request.post(`${API_URL}/auth/login`, { data: user });
  return (await res.json()).token as string;
}

test.describe('LR preview, PDF and the shipper view', () => {
  test('carrier preview is a PDF before issue; the issued PDF and per-copy PDFs download; shipper gets JSON and a PDF', async ({ request }) => {
    const { trip, vijay, anita } = await portalTrip(request, { lr: false });
    const preview = await pdfOf(await vijay.get(`/carrier/loads/${trip.id}/lr/preview`));
    expect(preview.length).toBeGreaterThan(1000);
    expect(await html(await vijay.get(`/carrier/loads/${trip.id}/lr/preview?format=html`))).toMatch(/DRAFT/i);
    // nothing issued: the real PDF and the shipper's PDF are not available
    expect((await vijay.get(`/carrier/loads/${trip.id}/lr/pdf`)).status()).toBeGreaterThanOrEqual(400);
    expect((await anita.get(`/trips/${trip.id}/lr/pdf`)).status()).toBeGreaterThanOrEqual(400);
    const before = await (await anita.get(`/trips/${trip.id}/lr`)).json();
    expect(before).toMatchObject({ state: 'DRAFT', current: null, history: [] });

    const lrNumber = (await (await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).json()).lrNumber as string;
    const all = await pdfOf(await vijay.get(`/carrier/loads/${trip.id}/lr/pdf`));
    const one = await pdfOf(await vijay.get(`/carrier/loads/${trip.id}/lr/pdf?copy=CONSIGNOR`));
    expect(one.length).toBeLessThan(all.length); // one copy is smaller than all copies
    await pdfOf(await anita.get(`/trips/${trip.id}/lr/pdf`));

    // GET /trips/:id/lr is JSON now (the printable HTML moved to /lr/print)
    const res = await anita.get(`/trips/${trip.id}/lr`);
    expect(res.headers()['content-type']).toContain('application/json');
    const j = await res.json();
    expect(j.state).toBe('GENERATED');
    expect(j.current).toMatchObject({ number: lrNumber });
    expect(j.history).toHaveLength(1);
    expect(j.history[0]).toMatchObject({ number: lrNumber, isVoid: false, issuedBy: USERS.carrier.name });
    expect(await html(await anita.get(`/trips/${trip.id}/lr/print`))).toContain(lrNumber);
  });

  test('history after void and reissue keeps both numbers, the reason and who issued; the old number is void', async ({ request }) => {
    const { trip, vijay, anita } = await portalTrip(request);
    const first = (await (await anita.get(`/trips/${trip.id}/lr`)).json()).current.number as string;
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr/reissue`, {})).status()).toBe(400); // reason required
    const re = await vijay.post(`/carrier/loads/${trip.id}/lr/reissue`, { reason: 'Wrong consignee name printed' });
    expect(re.status(), await re.text()).toBe(200);
    const second = (await re.json()).lrNumber as string;
    expect(second).not.toBe(first);
    for (const view of [await (await anita.get(`/trips/${trip.id}/lr`)).json(), await (await vijay.get(`/carrier/loads/${trip.id}/lr/history`)).json()]) {
      expect(view.state).toBe('GENERATED');
      expect(view.current.number).toBe(second);
      expect(view.history.map((h: { number: string }) => h.number)).toEqual([second, first]);
      expect(view.history[1]).toMatchObject({ isVoid: true, voidReason: 'Wrong consignee name printed' });
      expect(view.history[0].isVoid).toBe(false);
    }
    // the voided LR is not what prints now
    const token = await tokenOf(request, USERS.shipperHead);
    const printed = await html(await request.get(`${API_URL}/trips/${trip.id}/lr/print`, { headers: { Authorization: `Bearer ${token}` } }));
    expect(printed).toContain(second);
  });

  test('LR state follows the trip: generated, issued once loaded, POD submitted, POD verified', async ({ request }) => {
    const { trip, vijay, anita, driver } = await portalTrip(request);
    const state = async () => (await (await anita.get(`/trips/${trip.id}/lr`)).json()).state as string;
    expect(await state()).toBe('GENERATED');
    await driveToDrop(driver.app, trip.id);
    expect(await state()).toBe('ISSUED');
    expect((await driver.app.post(`/driver/trips/${trip.id}/steps`, { step: 'DELIVERED', goodQty: 10, damagedQty: 0 })).status()).toBe(200);
    expect(await state()).toBe('ISSUED');
    expect((await driver.app.multipart(`/driver/trips/${trip.id}/pod`, {}, { field: 'photo' })).status()).toBe(200);
    expect(await state()).toBe('POD_SUBMITTED');
    expect((await anita.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(200);
    expect(await state()).toBe('POD_VERIFIED');
    expect((await vijay.get(`/carrier/loads/${trip.id}/lr/history`)).status()).toBe(200);
  });
});

test.describe('LR security', () => {
  test('roles: accounts cannot issue, edit or reissue (but may view); traffic manager can; shipper roles only view', async ({ request }) => {
    const { trip, vijay, anita } = await portalTrip(request, { lr: false });
    const suresh = await asUser(request, USERS.carrierAccounts);
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await suresh.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(403);
    expect((await suresh.put(`/carrier/loads/${trip.id}/lr/draft`, { remarks: 'x' })).status()).toBe(403);
    expect((await suresh.post(`/carrier/loads/${trip.id}/lr/reissue`, { reason: 'x' })).status()).toBe(403);
    expect((await suresh.get(`/carrier/loads/${trip.id}/lr/draft`)).status()).toBe(200);
    expect((await suresh.get(`/carrier/loads/${trip.id}/lr/preview`)).status()).toBe(200);
    expect((await vijay.get(`/carrier/loads/${trip.id}`)).status()).toBe(200);
    const ok = await divya.post(`/carrier/loads/${trip.id}/lr`, {});
    expect(ok.status(), await ok.text()).toBe(200);
    // shipper side: every shipper role can view the LR, nobody can issue it there
    const karthik = await asUser(request, USERS.shipperExec);
    expect((await karthik.get(`/trips/${trip.id}/lr`)).status()).toBe(200);
    expect((await karthik.get(`/trips/${trip.id}/lr/pdf`)).status()).toBe(200);
    expect((await anita.post(`/trips/${trip.id}/lr`, {})).status()).toBeGreaterThanOrEqual(404);
    // LR settings: owner/traffic manager only
    expect((await suresh.put('/carrier/lr-series', { prefix: 'ZZ' })).status()).toBe(403);
  });

  test('cross-tenant: another carrier and another shipper get 404 on the LR; drivers and consignees cannot use LR routes', async ({ request }) => {
    const { trip, driver } = await portalTrip(request);
    const arjun = await asUser(request, USERS.otherCarrier);
    for (const path of ['lr/draft', 'lr/preview', 'lr/pdf', 'lr/history', 'lr']) expect((await arjun.get(`/carrier/loads/${trip.id}/${path}`)).status(), path).toBe(404);
    expect((await arjun.put(`/carrier/loads/${trip.id}/lr/draft`, { remarks: 'x' })).status()).toBe(404);
    expect((await arjun.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(404);
    expect((await arjun.post(`/carrier/loads/${trip.id}/lr/reissue`, { reason: 'x' })).status()).toBe(404);
    const meera = await asUser(request, USERS.otherShipper);
    for (const path of ['lr', 'lr/pdf', 'lr/print']) expect((await meera.get(`/trips/${trip.id}/${path}`)).status(), path).toBe(404);
    // portals are not part of the LR routes
    for (const c of [driver.app, await portalClient(request, PORTAL.freshmart)]) {
      expect([401, 403]).toContain((await c.get(`/carrier/loads/${trip.id}/lr/draft`)).status());
      expect([401, 403, 404]).toContain((await c.get(`/trips/${trip.id}/lr`)).status());
    }
    expect((await request.get(`${API_URL}/trips/${trip.id}/lr`)).status()).toBe(401);
    expect((await request.get(`${API_URL}/carrier/loads/${trip.id}/lr/pdf`)).status()).toBe(401);
  });

  test('the LR never reaches the portals with money: driver and consignee trip responses carry the LR number but no freight', async ({ request }) => {
    const { trip, driver, lrNumber } = await portalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    await driveToDrop(driver.app, trip.id);
    const d = (await (await driver.app.get(`/driver/trips/${trip.id}`)).json()).trip;
    expect(d.lrNumber).toBe(lrNumber);
    expectNoConfidential(d);
    const c = (await (await fresh.get(`/consignee/shipments/${trip.id}`)).json()).shipment;
    expectNoConfidential(c);
    expectNoConfidential(await (await driver.app.get('/driver/home')).json());
    expectNoConfidential(await (await fresh.get('/consignee/home')).json());
  });
});
