import { expect, test } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, uniq } from './helpers';
import { freshFleet } from './lr.helpers';
import { bookPune, carrierAccepts, refs } from './trips.helpers';
import { GEN, endOfValidity, ewbList, ewbTrip, generate, istDatePlus, moveClocks, norm, postWith } from './eway.helpers';

// E-way bill, Phase 1 (mock provider). Rules: docs/carrier/eway-bill-design.md section 4, API section 5.
// The server runs with EWAY_PROVIDER=mock and EWAY_MOCK_FAILURES=1 (playwright.config.ts).

type EwbView = { id: string; number: string; status: string; source: string; provider: string; vehicleNo: string | null; validUntil: string | null; generatedAt: string; invoiceNumber: string | null; extendCount: number; expiredNow: boolean; canCancel: boolean; canExtend: boolean; cancelNote: string | null; cancelReasonCode: string | null; vehicles: { vehicleNo: string; reasonCode: string }[] };
const ok201 = async (res: { status(): number; text(): Promise<string>; json(): Promise<unknown> }) => {
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as EwbView;
};
const err = async (res: { status(): number; json(): Promise<unknown> }, status: number, code: string) => {
  expect(res.status()).toBe(status);
  const e = ((await res.json()) as { error: { code: string; message: string; fields?: Record<string, string> } }).error;
  expect(e.code).toBe(code);
  return e;
};
const base = (id: string) => `/carrier/loads/${id}/eway`;
const MOCK_BANNER = /TEST\s*[-\u2014]\s*mock e-way bill/i;
/** Every object in a JSON value that has this id (the list shape is not important here). */
const findById = (node: unknown, id: string, out: Record<string, unknown>[] = []): Record<string, unknown>[] => {
  if (Array.isArray(node)) node.forEach((n) => findById(n, id, out));
  else if (node && typeof node === 'object') {
    if ((node as { id?: string }).id === id) out.push(node as Record<string, unknown>);
    Object.values(node).forEach((n) => findById(n, id, out));
  }
  return out;
};

test.describe('E-way bill API: requirement (which invoices need one)', () => {
  test('limit is exclusive (50,000 no, 50,001 yes); no invoice or no value is unknown and never blocks', async ({ request }) => {
    const t = await ewbTrip(request, { assign: false, invoices: [{ value: 50000 }, { value: 50001 }, { value: 40000 }] });
    const per = (await ewbList(t.vijay, t.trip.id)).requirement.perInvoice as { invoiceNumber: string; required: boolean | null; limit: number; reason: string }[];
    const by = (n: string) => per.find((p) => p.invoiceNumber === n)!;
    expect(by(t.invoiceNumbers[0])).toMatchObject({ required: false, limit: 50000 });
    expect(by(t.invoiceNumbers[1])).toMatchObject({ required: true, limit: 50000 });
    expect(by(t.invoiceNumbers[2]).required).toBe(false);

    // No invoice on the booking at all: UNKNOWN (null), not required.
    const trip = await bookPune(t.anita, t.r);
    expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    const none = (await ewbList(t.vijay, trip.id)).requirement.perInvoice;
    expect(none).toHaveLength(1);
    expect(none[0]).toMatchObject({ invoiceId: null, required: null });
  });

  test('same-state limit comes from the state table: MH 100,000, TN default 50,000; interstate stays 50,000', async ({ request }) => {
    const t = await ewbTrip(request, { assign: false, invoices: [{ value: 80000 }, { value: 120000 }, { value: 60000 }, { value: 60000 }] });
    const MH = '27AABCS1234F1Z9';
    const TN = '33AABCS1234F1Z5';
    const patch = async (i: number, g: string) => expect((await t.anita.patch(`/trips/${t.trip.id}/goods-invoices/${t.invoices[i].id}`, { fromGstin: g, toGstin: g })).status()).toBe(200);
    await patch(0, MH);
    await patch(1, MH);
    await patch(2, TN);
    const per = (await ewbList(t.vijay, t.trip.id)).requirement.perInvoice as { invoiceNumber: string; required: boolean; limit: number; reason: string }[];
    const by = (i: number) => per.find((p) => p.invoiceNumber === t.invoiceNumbers[i])!;
    expect(by(0)).toMatchObject({ required: false, limit: 100000 });
    expect(by(1)).toMatchObject({ required: true, limit: 100000 });
    expect(by(2)).toMatchObject({ required: true, limit: 50000 });
    expect(by(2).reason).toContain('same-state');
    expect(by(3)).toMatchObject({ required: true, limit: 50000 }); // Maharashtra to Telangana: interstate
    expect(by(3).reason).toContain('interstate');
  });
});

test.describe('E-way bill API: generate', () => {
  test('happy path: 12-digit number, ACTIVE, on the truck, first Part-B recorded, visible in the list', async ({ request }) => {
    const t = await ewbTrip(request);
    const pre = await t.vijay.get(`${base(t.trip.id)}/invoices/${t.invoiceId}/preview?distanceKm=300&withVehicle=true`);
    expect(pre.status()).toBe(200);
    const p = await pre.json();
    expect(p.missing).toEqual([]);
    expect(p.payload).toMatchObject({ docNo: t.invoiceNumbers[0], vehicleNo: norm(t.fleet!.truck.number), distanceKm: 300, vehicleType: 'R' });

    const e = await ok201(await generate(t.vijay, t.trip.id, t.invoiceId));
    expect(e.number).toMatch(/^\d{12}$/);
    expect(e).toMatchObject({ status: 'ACTIVE', source: 'GENERATED', provider: 'mock', vehicleNo: norm(t.fleet!.truck.number), invoiceNumber: t.invoiceNumbers[0] });
    expect(e.vehicles).toEqual([expect.objectContaining({ vehicleNo: norm(t.fleet!.truck.number), reasonCode: 'FIRST_TIME' })]);
    const list = await ewbList(t.vijay, t.trip.id);
    expect(list.ewayBills.map((x: EwbView) => x.number)).toEqual([e.number]);
    // Shipper sees the plain facts, no provider and no history.
    const sh = (await (await t.anita.get(`/trips/${t.trip.id}/eway`)).json()).ewayBills[0];
    expect(sh).toMatchObject({ number: e.number, status: 'ACTIVE', invoiceNumber: t.invoiceNumbers[0] });
    expect(sh).not.toHaveProperty('provider');
    expect(sh).not.toHaveProperty('vehicles');
  });

  test('validity: 1 day per 200 km (200 is 1 day, 201 is 2), ending 23:59:59 India time', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}] });
    const a = await ok201(await generate(t.vijay, t.trip.id, t.invoices[0].id, { distanceKm: 200, withVehicle: true }));
    const b = await ok201(await generate(t.vijay, t.trip.id, t.invoices[1].id, { distanceKm: 201, withVehicle: true }));
    expect(new Date(a.validUntil!).toISOString()).toBe(endOfValidity(a.generatedAt, 1));
    expect(new Date(b.validUntil!).toISOString()).toBe(endOfValidity(b.generatedAt, 2));
  });

  test('over-dimensional cargo: 1 day per 20 km (20 is 1 day, 21 is 2); the same 21 km is 1 day for a normal load', async ({ request }) => {
    const odc = await ewbTrip(request, { oversized: true, invoices: [{}, {}] });
    const a = await ok201(await generate(odc.vijay, odc.trip.id, odc.invoices[0].id, { distanceKm: 20, withVehicle: true }));
    const b = await ok201(await generate(odc.vijay, odc.trip.id, odc.invoices[1].id, { distanceKm: 21, withVehicle: true }));
    expect(new Date(a.validUntil!).toISOString()).toBe(endOfValidity(a.generatedAt, 1));
    expect(new Date(b.validUntil!).toISOString()).toBe(endOfValidity(b.generatedAt, 2));
    const normal = await ewbTrip(request);
    const c = await ok201(await generate(normal.vijay, normal.trip.id, normal.invoiceId, { distanceKm: 21, withVehicle: true }));
    expect(new Date(c.validUntil!).toISOString()).toBe(endOfValidity(c.generatedAt, 1));
  });

  test('EWB_DATA_MISSING names each field and who fills it; the shipper fixes it; Part-A first, vehicle later', async ({ request }) => {
    const t = await ewbTrip(request, { assign: false, invoices: [{ hsnCode: null }] }); // no HSN, no truck yet
    const pre = await (await t.vijay.get(`${base(t.trip.id)}/invoices/${t.invoiceId}/preview?distanceKm=300&withVehicle=true`)).json();
    expect(pre.missing).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'materials.0.hsnCode', owner: 'SHIPPER' }),
      expect.objectContaining({ field: 'vehicleNo', owner: 'CARRIER' }),
    ]));
    const e1 = await err(await generate(t.vijay, t.trip.id, t.invoiceId), 422, 'EWB_DATA_MISSING');
    expect(Object.keys(e1.fields!)).toEqual(expect.arrayContaining(['materials.0.hsnCode', 'vehicleNo']));
    expect((await ewbList(t.vijay, t.trip.id)).ewayBills).toEqual([]); // nothing was saved

    // The carrier asks the shipper; the shipper is told and sees an open request.
    const rq = await t.vijay.post(`${base(t.trip.id)}/request-data`, { invoiceId: t.invoiceId, fields: ['HSN code'], note: 'Needed for the e-way bill' });
    expect(rq.status(), await rq.text()).toBe(200);
    expect((await (await t.anita.get(`/trips/${t.trip.id}/eway`)).json()).dataRequests).toHaveLength(1);
    expect((await t.vijay.post(`${base(t.trip.id)}/request-data`, { invoiceId: t.invoiceId, fields: [] })).status()).toBe(400);

    // The shipper fills the HSN code; the request closes.
    const line = t.invoices[0].materials[0].id;
    expect((await t.anita.patch(`/trips/${t.trip.id}/goods-invoices/${t.invoiceId}`, { materials: [{ id: line, hsnCode: '09109100', uqc: 'CTN', quantity: 10, taxableValue: 100000, igstRate: 18 }] })).status()).toBe(200);
    expect((await (await t.anita.get(`/trips/${t.trip.id}/eway`)).json()).dataRequests, 'request should close after the shipper edits the invoice data').toHaveLength(0);

    // Part-A only (no vehicle yet): ACTIVE without a validity.
    const partA = await ok201(await generate(t.vijay, t.trip.id, t.invoiceId, { distanceKm: 300, withVehicle: false }));
    expect(partA).toMatchObject({ status: 'ACTIVE', vehicleNo: null, validUntil: null });
    // Truck assigned later: Part-B is entered as FIRST_TIME and the validity starts.
    const fleet = await freshFleet(request);
    expect((await t.vijay.post(`/carrier/loads/${t.trip.id}/assign`, { truckId: fleet.truck.id, driverId: fleet.driver.id })).status()).toBe(200);
    const withB = await (await t.vijay.post(`${base(t.trip.id)}/${partA.id}/vehicle`, { vehicleNo: fleet.truck.number, reasonCode: 'FIRST_TIME', fromPlace: 'Pune', fromStateCode: '27' })).json();
    expect(withB).toMatchObject({ vehicleNo: norm(fleet.truck.number) });
    expect(withB.validUntil).toBeTruthy();
    expect(withB.vehicles).toHaveLength(1);
    expect(withB.vehicles[0].reasonCode).toBe('FIRST_TIME');
  });

  test('EWB_TOTAL_MISMATCH: lines and charges must match the invoice value within Rs 1', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{ value: 118001 }, { value: 118002 }] }); // lines add up to 118,000
    expect((await generate(t.vijay, t.trip.id, t.invoices[0].id)).status()).toBe(201); // off by Rs 1: accepted
    const e = await err(await generate(t.vijay, t.trip.id, t.invoices[1].id), 422, 'EWB_TOTAL_MISMATCH');
    expect(Object.keys(e.fields!)).toEqual(['invoice.value']);
  });

  test('provider failures: each maps to its status and leaves no half-saved row', async ({ request }) => {
    const tag = uniq();
    const names = ['GSTIN', 'DIST', 'VEH', '500', 'TIMEOUT', 'DUP', 'TIMEOUT-SAVED'];
    const t = await ewbTrip(request, { invoices: names.map((n) => ({ number: `${tag}-${n.slice(0, 3)}`, fail: n })) });
    const inv = (n: string) => t.invoices.find((i) => i.number.toUpperCase().endsWith(`-FAIL-${n}`))!.id;
    const run = (n: string) => generate(t.vijay, t.trip.id, inv(n));

    expect((await err(await run('GSTIN'), 422, 'EWB_PROVIDER_REJECTED')).message).toContain('Invalid GSTIN');
    expect((await err(await run('DIST'), 422, 'EWB_PROVIDER_REJECTED')).message).toContain('Distance');
    expect((await err(await run('VEH'), 422, 'EWB_PROVIDER_REJECTED')).message).toContain('Vehicle number');
    await err(await run('500'), 502, 'EWB_PROVIDER_ERROR');
    await err(await run('TIMEOUT'), 504, 'EWB_PROVIDER_TIMEOUT');
    // Failed calls freed the invoices: no row, so another try is not blocked as "in progress".
    expect((await ewbList(t.vijay, t.trip.id)).ewayBills).toEqual([]);
    await err(await run('GSTIN'), 422, 'EWB_PROVIDER_REJECTED');

    // Already made on the portal: the number is fetched and kept (FETCHED).
    const dup = await ok201(await run('DUP'));
    expect(dup).toMatchObject({ status: 'ACTIVE', source: 'FETCHED' });
    expect(dup.number).toMatch(/^\d{12}$/);
    // The call timed out but the bill exists at the provider: recovered and kept.
    const saved = await ok201(await run('TIMEOUT-SAVED'));
    expect(saved).toMatchObject({ status: 'ACTIVE', source: 'GENERATED' });
    expect(saved.number).toMatch(/^\d{12}$/);

    const rows = (await ewbList(t.vijay, t.trip.id)).ewayBills as EwbView[];
    expect(rows.map((r) => r.status)).toEqual(['ACTIVE', 'ACTIVE']);
    expect(rows.map((r) => r.number).sort()).toEqual([dup.number, saved.number].sort());
  });

  test('the x-ewb-mock-fail header forces a failure on an ordinary invoice', async ({ request }) => {
    const t = await ewbTrip(request);
    const res = await postWith(request, USERS.carrier, `${base(t.trip.id)}/invoices/${t.invoiceId}/generate`, GEN, { 'x-ewb-mock-fail': 'GSTIN' });
    await err(res, 422, 'EWB_PROVIDER_REJECTED');
    expect((await ewbList(t.vijay, t.trip.id)).ewayBills).toEqual([]);
    await ok201(await generate(t.vijay, t.trip.id, t.invoiceId)); // without the header it works
  });

  test('a second Generate on the same invoice never makes two bills (IN_PROGRESS or ALREADY_ACTIVE)', async ({ request }) => {
    const t = await ewbTrip(request);
    const both = await Promise.all([generate(t.vijay, t.trip.id, t.invoiceId), generate(t.divya, t.trip.id, t.invoiceId)]);
    expect(both.map((r) => r.status()).sort()).toEqual([201, 409]);
    const loser = both.find((r) => r.status() === 409)!;
    expect(['EWB_IN_PROGRESS', 'EWB_ALREADY_ACTIVE']).toContain((await loser.json()).error.code);
    await err(await generate(t.vijay, t.trip.id, t.invoiceId), 409, 'EWB_ALREADY_ACTIVE');
    expect(((await ewbList(t.vijay, t.trip.id)).ewayBills as EwbView[]).filter((e) => e.status === 'ACTIVE')).toHaveLength(1);
  });

  test('a bad body is 400 and an unknown invoice is 404', async ({ request }) => {
    const t = await ewbTrip(request);
    expect((await generate(t.vijay, t.trip.id, t.invoiceId, { distanceKm: 0, withVehicle: true })).status()).toBe(400);
    expect((await generate(t.vijay, t.trip.id, t.invoiceId, { distanceKm: 300, withVehicle: 'yes' })).status()).toBe(400);
    expect((await generate(t.vijay, t.trip.id, 'no-such-invoice')).status()).toBe(404);
  });
});

test.describe('E-way bill API: fetch and manual', () => {
  test('fetch by number attaches a bill from the portal; one number cannot sit on two invoices', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}] });
    const number = `4${String(Date.now()).slice(-11)}`;
    const e = await ok201(await t.vijay.post(`${base(t.trip.id)}/fetch`, { number, invoiceId: t.invoices[0].id }));
    expect(e).toMatchObject({ number, source: 'FETCHED', status: 'ACTIVE' });
    await err(await t.vijay.post(`${base(t.trip.id)}/fetch`, { number, invoiceId: t.invoices[1].id }), 409, 'EWB_ALREADY_ACTIVE');
    await err(await t.vijay.post(`${base(t.trip.id)}/fetch`, { number: `4${number.slice(1, 11)}9`, invoiceId: t.invoices[0].id }), 409, 'EWB_ALREADY_ACTIVE'); // invoice already has one
    const bad = await t.vijay.post(`${base(t.trip.id)}/fetch`, { number: '12345', invoiceId: t.invoices[1].id });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.fields.number).toContain('12 digits');
    expect((await ewbList(t.vijay, t.trip.id)).ewayBills).toHaveLength(1);
  });

  test('manual entry is recorded as MANUAL on the truck; checks the number, the date and a reason; void needs no provider', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}] });
    const url = `${base(t.trip.id)}/manual`;
    const good = { number: `5${String(Date.now()).slice(-11)}`, validUntil: istDatePlus(new Date(), 3), invoiceId: t.invoices[0].id, reason: 'Made on the portal by the shipper' };
    expect((await (await t.vijay.post(url, { ...good, number: '123' })).json()).error.fields.number).toBeTruthy();
    expect((await (await t.vijay.post(url, { ...good, validUntil: istDatePlus(new Date(), -2) })).json()).error.fields.validUntil).toContain('expired');
    expect((await (await t.vijay.post(url, { ...good, reason: '' })).json()).error.fields.reason).toBeTruthy();
    const e = await ok201(await t.vijay.post(url, good));
    expect(e).toMatchObject({ source: 'MANUAL', status: 'ACTIVE', number: good.number, vehicleNo: norm(t.fleet!.truck.number) });
    await err(await t.vijay.post(url, { ...good, number: `5${String(Date.now()).slice(-10)}1` }), 409, 'EWB_ALREADY_ACTIVE'); // invoice already covered
    // A manual number cannot be extended here; cancel only voids it and says to cancel on the portal.
    await err(await t.vijay.post(`${base(t.trip.id)}/${e.id}/extend`, { reasonCode: 'ACCIDENT', remark: 'x', remainingKm: 100, fromPlace: 'Pune', fromPincode: '410501', fromStateCode: '27' }), 409, 'WRONG_STATE');
    const v = (await (await t.vijay.post(`${base(t.trip.id)}/${e.id}/cancel`, { reasonCode: 'DUPLICATE', remark: 'Entered twice' })).json()) as EwbView;
    expect(v.status).toBe('VOID');
    expect(v.cancelNote).toContain('portal');
    // A number without an invoice link is also allowed.
    await ok201(await t.vijay.post(url, { ...good, number: `6${String(Date.now()).slice(-11)}`, invoiceId: null }));
  });

  test('a typed number is unique per carrier: another carrier may enter it, the same carrier may not twice', async ({ request }) => {
    const a = await ewbTrip(request, { invoices: [{}, {}] });
    const number = `9${String(Date.now()).slice(-11)}`;
    const manual = (t: { trip: { id: string } }, invoiceId: string | null, n = number) => t.vijay.post(`${base(t.trip.id)}/manual`, { number: n, validUntil: istDatePlus(new Date(), 3), invoiceId, reason: 'Made on the portal' });
    await ok201(await manual(a, a.invoices[0].id));
    await err(await manual(a, a.invoices[1].id), 409, 'EWB_ALREADY_ACTIVE'); // same carrier, same number
    const sameCarrierOtherTrip = await ewbTrip(request);
    await err(await manual(sameCarrierOtherTrip, sameCarrierOtherTrip.invoiceId), 409, 'EWB_ALREADY_ACTIVE'); // still the same carrier
    // NorthStar enters Kaveri's active number on its own trip: accepted.
    const b = await ewbTrip(request, { northstar: true, assign: false });
    const other = await manual(b, b.invoiceId);
    expect(other.status(), await other.text()).toBe(201);
    expect((await other.json()).number).toBe(number);
  });
});

test.describe('E-way bill API: vehicle, cancel, extend, consolidate, print', () => {
  test('update vehicle keeps the history, checks the format and the reason, and only on an active bill', async ({ request }) => {
    const t = await ewbTrip(request);
    const e = await ok201(await generate(t.vijay, t.trip.id, t.invoiceId));
    const url = `${base(t.trip.id)}/${e.id}/vehicle`;
    const body = { vehicleNo: 'ka 01 ab 1234', reasonCode: 'BREAKDOWN', remark: 'Axle broke', fromPlace: 'Hosur', fromStateCode: '33' };
    expect((await (await t.vijay.post(url, { ...body, vehicleNo: 'BADVEH' })).json()).error.fields.vehicleNo).toBeTruthy();
    expect((await t.vijay.post(url, { ...body, reasonCode: 'WHIM' })).status()).toBe(400);
    expect((await t.vijay.post(url, { ...body, fromStateCode: '' })).status()).toBe(400);
    await err(await postWith(request, USERS.carrier, url, body, { 'x-ewb-mock-fail': 'VEH' }), 422, 'EWB_PROVIDER_REJECTED');
    const after = (await (await t.vijay.post(url, body)).json()) as EwbView;
    expect(after.vehicleNo).toBe('KA01AB1234');
    expect(after.vehicles.map((v) => [v.vehicleNo, v.reasonCode])).toEqual([['KA01AB1234', 'BREAKDOWN'], [norm(t.fleet!.truck.number), 'FIRST_TIME']]);
    // Cancelled bills cannot get a vehicle.
    expect((await t.vijay.post(`${base(t.trip.id)}/${e.id}/cancel`, { reasonCode: 'OTHERS', remark: 'x' })).status()).toBe(200);
    await err(await t.vijay.post(url, body), 409, 'WRONG_STATE');
  });

  test('truck change: assign returns the bills to update; the LR waits for the new Part-B, then issues and lists the bill', async ({ request }) => {
    const t = await ewbTrip(request);
    const e = await ok201(await generate(t.vijay, t.trip.id, t.invoiceId));
    const f2 = await freshFleet(request);
    const re = await t.vijay.post(`/carrier/loads/${t.trip.id}/assign`, { truckId: f2.truck.id, driverId: f2.driver.id });
    expect(re.status(), await re.text()).toBe(200);
    expect((await re.json()).ewbVehicleUpdateNeeded).toEqual([e.id]);
    expect((await ewbList(t.vijay, t.trip.id)).actions.vehicleMismatch).toEqual([e.id]);
    await err(await t.vijay.post(`/carrier/loads/${t.trip.id}/lr`, {}), 409, 'EWB_REQUIRED'); // bill is still on the old truck

    const up = await t.vijay.post(`${base(t.trip.id)}/${e.id}/vehicle`, { vehicleNo: f2.truck.number, reasonCode: 'TRANSHIPMENT', fromPlace: 'Pune', fromStateCode: '27' });
    expect(up.status(), await up.text()).toBe(200);
    expect((await ewbList(t.vijay, t.trip.id)).actions.vehicleMismatch).toEqual([]);
    const lr = await t.vijay.post(`/carrier/loads/${t.trip.id}/lr`, {});
    expect(lr.status(), await lr.text()).toBe(200);
    const d = (await (await t.vijay.get(`/carrier/loads/${t.trip.id}`)).json()).load;
    expect(d.execution.lr.ewayBills).toEqual([expect.objectContaining({ number: e.number })]);
    const html = await (await t.vijay.get(`/carrier/loads/${t.trip.id}/lr`)).text();
    expect(html).toContain(e.number);
    expect(html, 'LR print marks a mock bill').toMatch(MOCK_BANNER);
  });

  test('cancel: within 24 h; reason and remark required; not twice; after 24 h EWB_CANCEL_WINDOW_CLOSED; a new bill can follow', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}] });
    const a = await ok201(await generate(t.vijay, t.trip.id, t.invoices[0].id));
    const b = await ok201(await generate(t.vijay, t.trip.id, t.invoices[1].id));
    const url = (id: string) => `${base(t.trip.id)}/${id}/cancel`;
    expect((await t.vijay.post(url(a.id), { reasonCode: 'DUPLICATE' })).status()).toBe(400); // remark missing
    expect((await t.vijay.post(url(a.id), { reasonCode: 'NOPE', remark: 'x' })).status()).toBe(400);
    const c = (await (await t.vijay.post(url(a.id), { reasonCode: 'DATA_ENTRY_MISTAKE', remark: 'Wrong value' })).json()) as EwbView;
    expect(c).toMatchObject({ status: 'CANCELLED', cancelReasonCode: 'DATA_ENTRY_MISTAKE' });
    await err(await t.vijay.post(url(a.id), { reasonCode: 'DUPLICATE', remark: 'again' }), 409, 'WRONG_STATE');
    const again = await ok201(await generate(t.vijay, t.trip.id, t.invoices[0].id)); // invoice is free again
    expect(again.number).not.toBe(a.number);

    moveClocks(b.id, { generatedHoursAgo: 25 });
    expect(((await ewbList(t.vijay, t.trip.id)).ewayBills as EwbView[]).find((x) => x.id === b.id)!.canCancel).toBe(false);
    await err(await t.vijay.post(url(b.id), { reasonCode: 'DUPLICATE', remark: 'late' }), 409, 'EWB_CANCEL_WINDOW_CLOSED');
    moveClocks(again.id, { generatedHoursAgo: 23 }); // still inside the window
    expect((await t.vijay.post(url(again.id), { reasonCode: 'DUPLICATE', remark: 'in time' })).status()).toBe(200);
  });

  test('extend: only from 8 h before validity ends to 8 h after, with a vehicle, not for MANUAL', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}, {}] });
    const a = await ok201(await generate(t.vijay, t.trip.id, t.invoices[0].id));
    const b = await ok201(await generate(t.vijay, t.trip.id, t.invoices[1].id));
    const noVeh = await ok201(await generate(t.vijay, t.trip.id, t.invoices[2].id, { distanceKm: 300, withVehicle: false }));
    const body = { reasonCode: 'ACCIDENT', remark: 'Road blocked', remainingKm: 150, fromPlace: 'Hosur', fromPincode: '635109', fromStateCode: '33' };
    const url = (id: string) => `${base(t.trip.id)}/${id}/extend`;
    await err(await t.vijay.post(url(a.id), body), 409, 'EWB_EXTEND_WINDOW'); // days left
    moveClocks(a.id, { validInHours: 9 });
    await err(await t.vijay.post(url(a.id), body), 409, 'EWB_EXTEND_WINDOW'); // 9 h before the end: too early
    expect((await t.vijay.post(url(a.id), { ...body, remainingKm: 0 })).status()).toBe(400);
    moveClocks(a.id, { validInHours: 7 });
    const x = (await (await t.vijay.post(url(a.id), body)).json()) as EwbView;
    expect(x.extendCount).toBe(1);
    expect(new Date(x.validUntil!).getTime()).toBeGreaterThan(Date.now() + 8 * 3600_000); // new validity from now

    moveClocks(b.id, { validInHours: -9 }); // expired more than 8 h ago
    await err(await t.vijay.post(url(b.id), body), 409, 'EWB_EXTEND_WINDOW');
    moveClocks(b.id, { validInHours: -7 });
    const listed = ((await ewbList(t.vijay, t.trip.id)).ewayBills as EwbView[]).find((e) => e.id === b.id)!;
    expect(listed).toMatchObject({ status: 'ACTIVE', expiredNow: true, canExtend: true }); // "Expired, extend now"
    expect((await t.vijay.post(url(b.id), body)).status()).toBe(200);
    await err(await t.vijay.post(url(noVeh.id), body), 409, 'WRONG_STATE'); // no vehicle on the bill
  });

  test('consolidate: 2+ active bills on one vehicle; a new one supersedes the old; a vehicle mismatch is refused; prints', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}, {}] });
    const a = await ok201(await generate(t.vijay, t.trip.id, t.invoices[0].id));
    const b = await ok201(await generate(t.vijay, t.trip.id, t.invoices[1].id));
    const c = await ok201(await generate(t.vijay, t.trip.id, t.invoices[2].id, { distanceKm: 300, withVehicle: false }));
    const url = `${base(t.trip.id)}/consolidate`;
    expect((await t.vijay.post(url, { ewbIds: [a.id] })).status()).toBe(400);
    await err(await t.vijay.post(url, { ewbIds: [a.id, c.id] }), 409, 'WRONG_STATE'); // c has no vehicle
    const made = await t.vijay.post(url, { ewbIds: [a.id, b.id] });
    expect(made.status(), await made.text()).toBe(201);
    const cons = await made.json();
    expect(cons.number).toMatch(/^\d{12}$/);
    expect(cons.ewayBills).toHaveLength(2);
    const again = await (await t.vijay.post(url, { ewbIds: [a.id, b.id] })).json();
    const list = (await ewbList(t.vijay, t.trip.id)).consolidated as { id: string; status: string }[];
    expect(list.find((x) => x.id === cons.id)!.status).toBe('SUPERSEDED');
    expect(list.find((x) => x.id === again.id)!.status).toBe('ACTIVE');
    const pr = await t.vijay.get(`${base(t.trip.id)}/consolidated/${again.id}/print`);
    expect(pr.status()).toBe(200);
    expect(await pr.text()).toContain(again.number);
    expect((await t.vijay.post(`${base(t.trip.id)}/${b.id}/vehicle`, { vehicleNo: 'KA01AB1234', reasonCode: 'BREAKDOWN', fromPlace: 'Hosur', fromStateCode: '33' })).status()).toBe(200);
    await err(await t.vijay.post(url, { ewbIds: [a.id, b.id] }), 409, 'WRONG_STATE'); // different vehicles now
  });

  test('print: the carrier and the shipper get the page, marked as a mock bill; every other company gets 404', async ({ request }) => {
    const t = await ewbTrip(request);
    const e = await ok201(await generate(t.vijay, t.trip.id, t.invoiceId));
    for (const [who, url] of [[t.vijay, `${base(t.trip.id)}/${e.id}/print`], [t.anita, `/trips/${t.trip.id}/eway/${e.id}/print`]] as const) {
      const res = await who.get(url);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('text/html');
      const html = await res.text();
      expect(html).toContain(e.number);
      expect(html, 'mock bills must say they are test copies').toMatch(MOCK_BANNER);
    }
    const arjun = await asUser(request, USERS.otherCarrier);
    const meera = await asUser(request, USERS.otherShipper);
    expect((await arjun.get(`${base(t.trip.id)}/${e.id}/print`)).status()).toBe(404);
    expect((await meera.get(`/trips/${t.trip.id}/eway/${e.id}/print`)).status()).toBe(404);
    expect((await t.vijay.get(`${base(t.trip.id)}/no-such-bill/print`)).status()).toBe(404);
  });
});

test.describe('E-way bill API: roles and isolation', () => {
  test('ACCOUNTS can read and print but not write; TRAFFIC_MANAGER can generate', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}] });
    const suresh = await asUser(request, USERS.carrierAccounts);
    const e = await ok201(await generate(t.vijay, t.trip.id, t.invoices[0].id));
    const b = base(t.trip.id);
    expect((await suresh.get(b)).status()).toBe(200);
    expect((await suresh.get(`${b}/${e.id}/print`)).status()).toBe(200);
    const writes = [
      suresh.get(`${b}/invoices/${t.invoiceId}/preview`),
      generate(suresh, t.trip.id, t.invoices[1].id),
      suresh.post(`${b}/request-data`, { fields: ['x'] }),
      suresh.post(`${b}/fetch`, { number: '123456789012', invoiceId: t.invoiceId }),
      suresh.post(`${b}/manual`, {}),
      suresh.post(`${b}/consolidate`, { ewbIds: [e.id, e.id] }),
      suresh.post(`${b}/${e.id}/vehicle`, {}),
      suresh.post(`${b}/${e.id}/cancel`, {}),
      suresh.post(`${b}/${e.id}/extend`, {}),
    ];
    for (const r of await Promise.all(writes)) expect(r.status()).toBe(403);
    expect(((await ewbList(t.vijay, t.trip.id)).ewayBills as EwbView[]).map((x) => x.status)).toEqual(['ACTIVE']); // nothing changed
    await ok201(await generate(t.divya, t.trip.id, t.invoices[1].id));
  });

  test("another carrier, a shipper on the carrier routes, and another shipper cannot reach this trip's bills", async ({ request }) => {
    const t = await ewbTrip(request);
    const e = await ok201(await generate(t.vijay, t.trip.id, t.invoiceId));
    const b = base(t.trip.id);
    const arjun = await asUser(request, USERS.otherCarrier);
    expect((await arjun.get(b)).status()).toBe(404);
    expect((await arjun.get(`${b}/invoices/${t.invoiceId}/preview`)).status()).toBe(404);
    expect((await generate(arjun, t.trip.id, t.invoiceId)).status()).toBe(404);
    expect((await arjun.post(`${b}/${e.id}/cancel`, { reasonCode: 'DUPLICATE', remark: 'x' })).status()).toBe(404);
    expect((await arjun.post(`${b}/fetch`, { number: '123456789012', invoiceId: t.invoiceId })).status()).toBe(404);

    expect((await t.anita.get(b)).status()).toBe(403); // a shipper on a carrier route
    expect((await generate(t.anita, t.trip.id, t.invoiceId)).status()).toBe(403);

    const meera = await asUser(request, USERS.otherShipper);
    for (const url of [`/trips/${t.trip.id}/eway`, `/trips/${t.trip.id}/goods-invoices`]) expect((await meera.get(url)).status(), url).toBe(404);
    expect((await meera.patch(`/trips/${t.trip.id}/goods-invoices/${t.invoiceId}`, { value: 1 })).status()).toBe(404);

    // A bill of one trip cannot be used through another trip of the same carrier.
    const other = await ewbTrip(request);
    expect((await other.vijay.post(`${base(other.trip.id)}/${e.id}/cancel`, { reasonCode: 'DUPLICATE', remark: 'x' })).status()).toBe(404);
    expect((await other.vijay.get(`${base(other.trip.id)}/${e.id}/print`)).status()).toBe(404);
  });

  test('a carrier that is only quoting sees no tax data (HSN, taxable value, GST) on the load list or detail; the winner does', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const tag = uniq();
    const line = { name: `Tax line ${tag}`, packageQty: 10, packageUnit: 'Cartons', weightKg: 100, invoice: { number: `Q-${tag}`, date: istDatePlus(new Date(), 0), value: 118000 }, hsnCode: '09109100', uqc: 'CTN', quantity: 10, taxableValue: 100000, igstRate: 18 };
    const trip = await bookPune(anita, r, { materials: [line], weightTonnes: 9 });
    const vijay = await asUser(request, USERS.carrier); // holds the offer, has not accepted
    const detail = await (await vijay.get(`/carrier/loads/${trip.id}`)).json();
    const inDetail = (detail.load.materials ?? []) as { tax?: unknown; weightKg: unknown; invoice: unknown }[];
    expect(inDetail.length).toBeGreaterThan(0);
    for (const m of inDetail) {
      expect(m.tax ?? null, 'tax in load detail').toBeNull();
      expect(m.weightKg).toBeNull();
      expect(m.invoice).toBeNull();
    }
    const listed = findById(await (await vijay.get('/carrier/loads')).json(), trip.id);
    expect(listed.length).toBeGreaterThan(0);
    for (const row of listed) for (const m of ((row.materials ?? []) as { tax?: unknown }[])) expect(m.tax ?? null, 'tax in load list').toBeNull();
    expect(JSON.stringify(detail)).not.toContain('09109100');
    expect(JSON.stringify(detail)).not.toContain('100000');

    // After the carrier accepts (wins the load) the same screen carries the tax data.
    expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
    const won = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.materials as { tax?: unknown }[];
    expect(won[0].tax).toBeTruthy();
  });
});

test.describe('E-way bill API: the LR gate', () => {
  test('a required invoice without a bill on the truck is EWB_REQUIRED; only the owner can override, with a reason; small invoices pass', async ({ request }) => {
    const t = await ewbTrip(request);
    const lr = `/carrier/loads/${t.trip.id}/lr`;
    const e = await err(await t.vijay.post(lr, {}), 409, 'EWB_REQUIRED');
    expect(Object.keys(e.fields!)).toEqual([`invoice.${t.invoiceNumbers[0]}`]);
    expect((await t.divya.post(lr, { ewbOverride: { reason: 'Customer in a hurry' } })).status()).toBe(403); // traffic manager
    const noReason = await t.vijay.post(lr, { ewbOverride: {} });
    expect(noReason.status()).toBe(400);
    expect(Object.keys((await noReason.json()).error.fields).join()).toContain('ewbOverride');
    const done = await t.vijay.post(lr, { ewbOverride: { reason: 'Portal is down, bill will follow' } });
    expect(done.status(), await done.text()).toBe(200);
    expect((await ewbList(t.vijay, t.trip.id)).actions.override).toMatchObject({ reason: 'Portal is down, bill will follow' });

    const small = await ewbTrip(request, { invoices: [{ value: 40000, taxable: 33898.31 }] });
    expect((await small.vijay.post(`/carrier/loads/${small.trip.id}/lr`, {})).status()).toBe(200); // under the limit: no bill needed
  });

  test('with an ACTIVE bill on the truck the LR issues and shows it; the old ewayBill fields are gone', async ({ request }) => {
    const t = await ewbTrip(request);
    const e = await ok201(await generate(t.vijay, t.trip.id, t.invoiceId));
    const res = await t.vijay.post(`/carrier/loads/${t.trip.id}/lr`, { ewayBill: '331012345678', ewayValidUntil: istDatePlus(new Date(), 3) });
    expect(res.status(), await res.text()).toBe(200);
    const lr = (await (await t.vijay.get(`/carrier/loads/${t.trip.id}`)).json()).load.execution.lr;
    expect(lr.ewayBills.map((x: { number: string }) => x.number)).toEqual([e.number]); // the typed number was not used
    expect(lr).not.toHaveProperty('ewayBill');
  });
});

test.describe('E-way bill API: shipper side', () => {
  test('shipper cancel: LR void, MANUAL bill void, GENERATED bill stays ACTIVE and the carrier is told to cancel it', async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}] });
    const gen = await ok201(await generate(t.vijay, t.trip.id, t.invoices[0].id));
    const man = await ok201(await t.vijay.post(`${base(t.trip.id)}/manual`, { number: `7${String(Date.now()).slice(-11)}`, validUntil: istDatePlus(new Date(), 3), invoiceId: t.invoices[1].id, reason: 'Made by hand' }));
    const res = await t.anita.post(`/trips/${t.trip.id}/cancel`, { reason: 'ORDER_CANCELLED', note: 'Buyer withdrew' });
    expect(res.status(), await res.text()).toBe(200);
    const rows = (await ewbList(t.vijay, t.trip.id)).ewayBills as EwbView[];
    expect(rows.find((r) => r.id === gen.id)!.status).toBe('ACTIVE');
    expect(rows.find((r) => r.id === man.id)!.status).toBe('VOID');
    const shipperSees = (await (await t.anita.get(`/trips/${t.trip.id}/eway`)).json()).ewayBills as EwbView[];
    expect(shipperSees.map((r) => r.status).sort()).toEqual(['ACTIVE', 'VOID']);
    const notes = (await (await t.vijay.get('/notifications')).json()).notifications as { tripId: string; title: string }[];
    expect(notes.some((n) => n.tripId === t.trip.id && n.title.includes(gen.number))).toBe(true);
    expect(notes.some((n) => n.tripId === t.trip.id && n.title.includes(man.number))).toBe(false); // the void one needs nothing
    // The carrier then cancels the government bill (within 24 h) and the shipper sees it.
    expect((await t.vijay.post(`${base(t.trip.id)}/${gen.id}/cancel`, { reasonCode: 'ORDER_CANCELLED', remark: 'Shipment cancelled' })).status()).toBe(200);
    expect(((await (await t.anita.get(`/trips/${t.trip.id}/eway`)).json()).ewayBills as EwbView[]).find((r) => r.id === gen.id)!.status).toBe('CANCELLED');
  });

  test('goods-invoice PATCH: validated, and blocked with 409 EWB_ACTIVE while a bill is live', async ({ request }) => {
    const t = await ewbTrip(request);
    const g = await (await t.anita.get(`/trips/${t.trip.id}/goods-invoices`)).json();
    expect(g.invoices[0]).toMatchObject({ number: t.invoiceNumbers[0], value: 118000, locked: false });
    const url = `/trips/${t.trip.id}/goods-invoices/${t.invoiceId}`;
    const line = t.invoices[0].materials[0].id;
    const bad = await t.anita.patch(url, { materials: [{ id: line, hsnCode: 'abc' }] });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.fields['materials.0.hsnCode']).toBeTruthy();
    expect((await t.anita.patch(url, { materials: [{ id: 'not-a-line', hsnCode: '19053100' }] })).status()).toBe(400);
    const good = await t.anita.patch(url, { materials: [{ id: line, hsnCode: '19053100', uqc: 'CTN', quantity: 10, taxableValue: 100000, igstRate: 18 }] });
    expect(good.status(), await good.text()).toBe(200);
    expect((await good.json()).invoice.materials[0].hsnCode).toBe('19053100');

    const e = await ok201(await generate(t.vijay, t.trip.id, t.invoiceId));
    await err(await t.anita.patch(url, { value: 120000 }), 409, 'EWB_ACTIVE');
    expect((await (await t.anita.get(`/trips/${t.trip.id}/goods-invoices`)).json()).invoices[0].locked).toBe(true);
    expect((await t.vijay.post(`${base(t.trip.id)}/${e.id}/cancel`, { reasonCode: 'DATA_ENTRY_MISTAKE', remark: 'Value was wrong' })).status()).toBe(200);
    expect((await t.anita.patch(url, { value: 118000 })).status()).toBe(200); // free again after the cancel
  });

  test("the shipper's activity never shows the carrier-only actions EWB_REQUIREMENT_OVERRIDDEN and EWB_CONSOLIDATED", async ({ request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}, {}] });
    const a = await ok201(await generate(t.vijay, t.trip.id, t.invoices[0].id));
    const b = await ok201(await generate(t.vijay, t.trip.id, t.invoices[1].id));
    expect((await t.vijay.post(`${base(t.trip.id)}/consolidate`, { ewbIds: [a.id, b.id] })).status()).toBe(201);
    expect((await t.vijay.post(`/carrier/loads/${t.trip.id}/lr`, { ewbOverride: { reason: 'Third invoice follows' } })).status()).toBe(200); // invoice 3 has no bill
    // The shipper's trip page and activity feed do not show them.
    const trip = (await (await t.anita.get(`/trips/${t.trip.id}`)).json()).trip;
    const actions = (trip.activity as { action: string }[]).map((x) => x.action);
    expect(actions.length).toBeGreaterThan(0);
    expect(actions).not.toContain('EWB_REQUIREMENT_OVERRIDDEN');
    expect(actions).not.toContain('EWB_CONSOLIDATED');
    const feed = JSON.stringify(await (await t.anita.get(`/activity?days=1&limit=200`)).json());
    expect(feed).not.toContain('EWB_REQUIREMENT_OVERRIDDEN');
    expect(feed).not.toContain('EWB_CONSOLIDATED');
  });
});

test.describe('E-way bill API: integration stand-in', () => {
  test('truck stand-in: a typed number is recorded as MANUAL; without one the mock generates it', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const key = { 'x-integration-key': 'dev-integration-key' };
    for (const typed of [true, false]) {
      const trip = await bookPune(anita, r, { materials: [{ name: 'Spices', packageQty: 10, packageUnit: 'Cartons', weightKg: 100, invoice: { number: `IS-${uniq()}`, date: istDatePlus(new Date(), 0), value: 118000 }, hsnCode: '09109100', uqc: 'CTN', quantity: 10, taxableValue: 100000, igstRate: 18 }], weightTonnes: 9 });
      expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
      const data: Record<string, unknown> = { truckNumber: `TN${10 + Math.floor(Math.random() * 89)}IS${1000 + Math.floor(Math.random() * 8999)}`, driverName: 'Murugan V', driverPhone: '9790000008', lrNumber: `IS-${trip.number.slice(3)}-${typed ? 'T' : 'G'}` };
      if (typed) Object.assign(data, { ewayBillNumber: `8${String(Date.now()).slice(-11)}`, ewayValidUntil: new Date(Date.now() + 3 * 86400_000).toISOString() });
      const res = await request.post(`${API_URL}/integration/trips/${trip.number}/truck`, { headers: key, data });
      expect(res.status(), await res.text()).toBe(200);
      const vijay = await asUser(request, USERS.carrier);
      const bills = (await ewbList(vijay, trip.id)).ewayBills as EwbView[];
      expect(bills, typed ? 'typed number' : 'generated').toHaveLength(1);
      expect(bills[0].source).toBe(typed ? 'MANUAL' : 'GENERATED');
      expect(bills[0].number).toMatch(/^\d{12}$/);
    }
  });
});
