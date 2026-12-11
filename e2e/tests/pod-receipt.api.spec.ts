import { expect, test } from '@playwright/test';
import { USERS, asUser, PNG } from './helpers';
import { PORTAL, portalClient } from './portals.helpers';
import { carrierPod } from './trips.helpers';
import { deliveredPortalTrip, errOf } from './lr-pod.helpers';

/** POD verification (upload never approves) and the consignee receipt (expected vs received, discrepancies). */
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const tripOf = async (c: { get(p: string): Promise<any> }, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;
const pages = (n: number) => Array.from({ length: n }, (_, i) => ({ field: 'files', name: `page-${i + 1}.png` }));

test.describe('POD: upload, review, reject, re-upload, approve', () => {
  test('a multi-page upload is pending, never approved by itself; the shipper sees every page', async ({ request }) => {
    const { trip, driver, anita, vijay } = await deliveredPortalTrip(request);
    const app = driver.app;
    expect((await app.form(`/driver/trips/${trip.id}/pod`, {}, [])).status()).toBe(400); // no pages
    expect((await app.form(`/driver/trips/${trip.id}/pod`, {}, [{ field: 'files', name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('no') }])).status()).toBe(400);
    expect((await app.form(`/driver/trips/${trip.id}/pod`, {}, pages(11))).status()).toBe(400); // at most 10
    const up = await app.form(`/driver/trips/${trip.id}/pod`, { remarks: 'Signed and stamped' }, [...pages(2), { field: 'files', name: 'back.pdf', mimeType: 'application/pdf', buffer: PDF }]);
    expect(up.status(), await up.text()).toBe(200);
    expect((await up.json()).trip.pod).toMatchObject({ uploaded: true, accepted: false, status: 'PENDING_VERIFICATION' });
    expect((await up.json()).trip.pod.pages).toHaveLength(3);

    // Delivered stays delivered; nothing is billable yet
    const t = await tripOf(anita, trip.id);
    expect(t.status).toBe('DELIVERED');
    expect(t.pod).toMatchObject({ accepted: false });
    const pods = (await (await anita.get(`/trips/${trip.id}/pods`)).json()).pods;
    expect(pods).toHaveLength(1);
    expect(pods[0]).toMatchObject({ status: 'PENDING_VERIFICATION', remarks: 'Signed and stamped' });
    expect(pods[0].pages).toHaveLength(3);
    const first = await anita.get(pods[0].pages[0].url);
    expect(first.status()).toBe(200);
    expect(first.headers()['content-type']).toContain('image/png');
    expect((await anita.get(pods[0].pages[2].url)).headers()['content-type']).toContain('application/pdf');
    // The carrier sees the same pages; a second upload is refused while one waits
    expect((await (await vijay.get(`/carrier/loads/${trip.id}/pod`)).json()).pod.current.pages).toHaveLength(3);
    const dup = await app.form(`/driver/trips/${trip.id}/pod`, {}, pages(1));
    expect(dup.status()).toBe(409);
    expect((await errOf(dup)).code).toBe('DUPLICATE');
    expect((await carrierPod(vijay, trip.id, { lrNumber: trip.number }, 1)).status()).toBe(409);
  });

  test('reject needs a reason; the trip stays delivered; the driver sees the reason, uploads again; the first POD is kept; approve moves on', async ({ request }) => {
    const { trip, driver, anita, vijay } = await deliveredPortalTrip(request);
    const app = driver.app;
    expect((await app.form(`/driver/trips/${trip.id}/pod`, {}, pages(1))).status()).toBe(200);
    const noReason = await anita.post(`/trips/${trip.id}/pod/reject`, {});
    expect(noReason.status()).toBe(400);
    expect((await errOf(noReason)).fields!.reason).toBeTruthy();
    expect((await anita.post(`/trips/${trip.id}/pod/reject`, { reason: 'Stamp missing on page 2' })).status()).toBe(200);
    expect((await tripOf(anita, trip.id)).status).toBe('DELIVERED');

    let d = (await (await app.get(`/driver/trips/${trip.id}`)).json()).trip;
    expect(d.pod).toMatchObject({ status: 'REJECTED', rejectReason: 'Stamp missing on page 2', canUpload: true, accepted: false });
    const carrierView = (await (await vijay.get(`/carrier/loads/${trip.id}/pod`)).json()).pod;
    expect(carrierView.current).toMatchObject({ status: 'REJECTED', rejectReason: 'Stamp missing on page 2' });
    expect(carrierView.canUpload).toBe(true);
    // a rejected POD cannot be approved again
    expect((await anita.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(409);

    // Re-upload (two pages this time)
    const again = await app.form(`/driver/trips/${trip.id}/pod`, {}, pages(2));
    expect(again.status(), await again.text()).toBe(200);
    const pods = (await (await anita.get(`/trips/${trip.id}/pods`)).json()).pods;
    expect(pods.map((p: { status: string }) => p.status)).toEqual(['PENDING_VERIFICATION', 'REJECTED']);
    expect(pods[1]).toMatchObject({ rejectReason: 'Stamp missing on page 2', verifiedBy: USERS.shipperHead.name });
    expect(pods[1].pages).toHaveLength(1); // the rejected one keeps its page
    expect((await anita.get(pods[1].pages[0].url)).status()).toBe(200);

    expect((await anita.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(200);
    const t = await tripOf(anita, trip.id);
    expect(t.status).toBe('POD_RECEIVED');
    expect((await (await anita.get(`/trips/${trip.id}/pods`)).json()).pods.map((p: { status: string }) => p.status)).toEqual(['APPROVED', 'REJECTED']);
    d = (await (await app.get(`/driver/trips/${trip.id}`)).json()).trip;
    expect(d.pod).toMatchObject({ status: 'APPROVED', accepted: true, canUpload: false });
    // decided already
    expect((await anita.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(409);
    expect((await anita.post(`/trips/${trip.id}/pod/reject`, { reason: 'late' })).status()).toBe(409);
    expect((await app.form(`/driver/trips/${trip.id}/pod`, {}, pages(1))).status()).toBe(409);
  });

  test('the carrier desk uploads too (LR number required) and it also waits for the shipper', async ({ request }) => {
    const { trip, anita, vijay, lrNumber } = await deliveredPortalTrip(request);
    expect((await carrierPod(vijay, trip.id, {}, 1)).status()).toBe(400); // LR number
    const res = await carrierPod(vijay, trip.id, { lrNumber: lrNumber!, remarks: 'Received at depot' }, 3);
    expect(res.status(), await res.text()).toBe(200);
    expect((await tripOf(anita, trip.id)).status).toBe('DELIVERED');
    expect((await (await anita.get(`/trips/${trip.id}/pods`)).json()).pods[0]).toMatchObject({ status: 'PENDING_VERIFICATION', remarks: 'Received at depot' });
    expect((await anita.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(200);
    expect((await tripOf(anita, trip.id)).status).toBe('POD_RECEIVED');
  });

  test('the consignee confirming receipt does not approve the POD, and the approval does not touch the receipt', async ({ request }) => {
    const { trip, driver, anita } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    const rc = await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED' });
    expect(rc.status(), await rc.text()).toBe(200);
    let t = await tripOf(anita, trip.id);
    expect(t.status).toBe('DELIVERED');
    expect(t.pod).toMatchObject({ accepted: false });
    expect((await (await anita.get(`/trips/${trip.id}/pods`)).json()).pods).toEqual([]);
    expect((await anita.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(409); // there is no POD yet
    expect((await driver.app.form(`/driver/trips/${trip.id}/pod`, {}, pages(1))).status()).toBe(200);
    expect((await anita.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(200);
    t = await tripOf(anita, trip.id);
    expect(t.status).toBe('POD_RECEIVED');
    expect(t.receipt).toMatchObject({ outcome: 'ACCEPTED' });
    // the consignee has no POD route at all
    expect((await fresh.form(`/consignee/shipments/${trip.id}/pod`, {}, pages(1))).status()).toBeGreaterThanOrEqual(403);
  });

  test('roles and isolation: booking executive cannot verify; other shipper, other carrier and other driver are refused', async ({ request }) => {
    const { trip, driver, anita, vijay } = await deliveredPortalTrip(request);
    expect((await driver.app.form(`/driver/trips/${trip.id}/pod`, {}, pages(1))).status()).toBe(200);
    const karthik = await asUser(request, USERS.shipperExec);
    const accept = await karthik.post(`/trips/${trip.id}/pod/accept`);
    expect(accept.status()).toBe(403);
    expect((await errOf(accept)).message).toMatch(/logistics head or an approver/);
    expect((await karthik.post(`/trips/${trip.id}/pod/reject`, { reason: 'x' })).status()).toBe(403);
    expect((await karthik.get(`/trips/${trip.id}/pods`)).status()).toBe(200); // may look
    // an approver may verify
    const priya = await asUser(request, { email: 'priya@sunrisefoods.test', password: 'Shipper@123' });
    expect((await priya.post(`/trips/${trip.id}/pod/reject`, { reason: 'Blurry' })).status()).toBe(200);
    // other tenants
    const meera = await asUser(request, USERS.otherShipper);
    expect((await meera.post(`/trips/${trip.id}/pod/accept`)).status()).toBe(404);
    expect((await meera.post(`/trips/${trip.id}/pod/reject`, { reason: 'x' })).status()).toBe(404);
    expect((await meera.get(`/trips/${trip.id}/pods`)).status()).toBe(404);
    const arjun = await asUser(request, USERS.otherCarrier);
    expect((await carrierPod(arjun, trip.id, { lrNumber: 'X' }, 1)).status()).toBe(404);
    expect((await arjun.get(`/carrier/loads/${trip.id}/pod`)).status()).toBe(404);
    const harish = await portalClient(request, PORTAL.harish);
    expect((await harish.form(`/driver/trips/${trip.id}/pod`, {}, pages(1))).status()).toBe(404);
    // the carrier cannot approve its own POD through the shipper route
    expect([401, 403, 404]).toContain((await vijay.post(`/trips/${trip.id}/pod/accept`)).status());
    expect([401, 403]).toContain((await driver.app.post(`/trips/${trip.id}/pod/accept`)).status());
    expect((await tripOf(anita, trip.id)).status).toBe('DELIVERED');
  });
});

test.describe('Receipt by the consignee: full, partial, shortage, damage, wrong goods, reject', () => {
  const receipt = (c: { post(p: string, d?: unknown): Promise<any> }, id: string, body: Record<string, unknown>) => c.post(`/consignee/shipments/${id}/receipt`, body);

  test('received in full: expected 10, received 10, no discrepancy; the trip material quantities are untouched', async ({ request }) => {
    const { trip, anita, vijay } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    const before = (await tripOf(anita, trip.id)).materials;
    const res = await receipt(fresh, trip.id, { outcome: 'ACCEPTED', receiverName: 'Sravani K', receiverContact: '9000000001' });
    expect(res.status(), await res.text()).toBe(200);
    const r = (await res.json()).shipment.receiptDetail;
    expect(r).toMatchObject({ outcome: 'ACCEPTED', expectedQty: 10, unit: 'Cartons', receivedQty: 10, shortQty: 0, damagedQty: 0, wrongQty: 0, differenceQty: 0, discrepancyStatus: null, receiverName: 'Sravani K', onBehalf: false });
    expect((await tripOf(anita, trip.id)).materials).toEqual(before);
    expect((await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.receipt).toMatchObject({ outcome: 'ACCEPTED' });
  });

  test('partial receipt: 8 of 10, 2 short, opens a discrepancy; expected stays 10 and the shipment lines stay 10', async ({ request }) => {
    const { trip, anita } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    const before = (await tripOf(anita, trip.id)).materials;
    const res = await receipt(fresh, trip.id, { outcome: 'PARTIAL', receivedQty: 8 }); // short is worked out from expected and received
    expect(res.status(), await res.text()).toBe(200);
    const t = await tripOf(anita, trip.id);
    expect(t.receipt).toMatchObject({ outcome: 'PARTIAL', expectedQty: 10, receivedQty: 8, shortQty: 2, differenceQty: 2, discrepancyStatus: 'OPEN' });
    expect(t.materials).toEqual(before);
    expect(t.materials[0].packageQty).toBe(10);
    expect(t.status).toBe('DELIVERED');
  });

  test('numbers are checked: partial needs a shortage, a full receipt cannot be short, received plus short must be the shipped quantity', async ({ request }) => {
    const { trip } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    const bad = async (body: Record<string, unknown>) => (await errOf(await receipt(fresh, trip.id, body))).fields!;
    expect(await bad({ outcome: 'PARTIAL' })).toHaveProperty('shortQty'); // nothing short
    expect(await bad({ outcome: 'PARTIAL', receivedQty: 8, shortQty: 2, damagedQty: 1 })).toHaveProperty('outcome');
    expect(await bad({ outcome: 'ACCEPTED', receivedQty: 9, shortQty: 1 })).toHaveProperty('outcome');
    expect(await bad({ outcome: 'ACCEPTED_WITH_DISCREPANCY', receivedQty: 10, remarks: 'x' })).toHaveProperty('damagedQty');
    expect(await bad({ outcome: 'ACCEPTED_WITH_DISCREPANCY', receivedQty: 9, shortQty: 5, damagedQty: 1, remarks: 'x' })).toHaveProperty('receivedQty');
    expect(await bad({ outcome: 'ACCEPTED_WITH_DISCREPANCY', receivedQty: 10, damagedQty: 11, remarks: 'x' })).toHaveProperty('damagedQty');
    expect(await bad({ outcome: 'ACCEPTED', receivedQty: -1 })).toBeTruthy();
    expect(await bad({ outcome: 'MAYBE' })).toHaveProperty('outcome');
    expect(await bad({ outcome: 'ACCEPTED', receivedAt: new Date(Date.now() + 86400_000).toISOString() })).toHaveProperty('receivedAt');
  });

  test('damage with a photo: 1 short, 1 damaged, remarks, photo kept for the shipper only', async ({ request }) => {
    const { trip, anita, vijay } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    const photo = await fresh.form(`/consignee/shipments/${trip.id}/files`, {}, [{ field: 'file', name: 'damage.png', buffer: PNG }]);
    expect(photo.status(), await photo.text()).toBe(201);
    const res = await receipt(fresh, trip.id, { outcome: 'ACCEPTED_WITH_DISCREPANCY', receivedQty: 9, shortQty: 1, damagedQty: 1, remarks: 'One crushed, one missing' });
    expect(res.status(), await res.text()).toBe(200);
    const s = (await res.json()).shipment;
    expect(s.receiptDetail).toMatchObject({ outcome: 'ACCEPTED_WITH_DISCREPANCY', expectedQty: 10, receivedQty: 9, shortQty: 1, damagedQty: 1, wrongQty: 0, discrepancyStatus: 'OPEN' });
    expect(s.documents.files).toHaveLength(1);
    const file = await anita.get(`/trips/${trip.id}/files/${s.documents.files[0].id}`);
    expect(file.status()).toBe(200);
    expect((await vijay.get(`/carrier/loads/${trip.id}/files/${s.documents.files[0].id}`)).status()).toBe(404);
    expect((await tripOf(anita, trip.id)).receipt).toMatchObject({ discrepancyStatus: 'OPEN', remarks: 'One crushed, one missing' });
  });

  test('wrong goods are counted separately from damage; remarks are required', async ({ request }) => {
    const { trip, anita } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    expect((await receipt(fresh, trip.id, { outcome: 'ACCEPTED_WITH_DISCREPANCY', receivedQty: 10, wrongQty: 3 })).status()).toBe(400); // no remarks
    const res = await receipt(fresh, trip.id, { outcome: 'ACCEPTED_WITH_DISCREPANCY', receivedQty: 10, wrongQty: 3, remarks: '3 cartons are a different SKU' });
    expect(res.status(), await res.text()).toBe(200);
    expect((await tripOf(anita, trip.id)).receipt).toMatchObject({ wrongQty: 3, damagedQty: 0, shortQty: 0, receivedQty: 10, discrepancyStatus: 'OPEN' });
  });

  test('rejection needs a reason; nothing is counted as received', async ({ request }) => {
    const { trip, anita } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    const no = await receipt(fresh, trip.id, { outcome: 'REJECTED' });
    expect(no.status()).toBe(400);
    expect((await errOf(no)).fields!.rejectReason).toBeTruthy();
    const res = await receipt(fresh, trip.id, { outcome: 'REJECTED', rejectReason: 'Order was cancelled by the store' });
    expect(res.status(), await res.text()).toBe(200);
    expect((await tripOf(anita, trip.id)).receipt).toMatchObject({ outcome: 'REJECTED', rejectReason: 'Order was cancelled by the store', receivedQty: null, discrepancyStatus: 'OPEN', expectedQty: 10 });
    expect((await receipt(fresh, trip.id, { outcome: 'ACCEPTED' })).status()).toBe(409);
  });
});

test.describe('Receipt on behalf of the consignee and discrepancy resolution (shipper)', () => {
  test('a shipper user records the receipt; it is marked on behalf; it cannot be recorded twice', async ({ request }) => {
    const { trip, anita } = await deliveredPortalTrip(request);
    const karthik = await asUser(request, USERS.shipperExec);
    const res = await karthik.post(`/trips/${trip.id}/receipt`, { outcome: 'PARTIAL', receivedQty: 9, receiverName: 'Dock 3', remarks: 'Phoned the store' });
    expect(res.status(), await res.text()).toBe(201);
    expect((await res.json()).receipt).toMatchObject({ outcome: 'PARTIAL', onBehalf: true, shortQty: 1, expectedQty: 10, receiverName: 'Dock 3' });
    expect((await tripOf(anita, trip.id)).receipt).toMatchObject({ onBehalf: true, discrepancyStatus: 'OPEN' });
    expect((await anita.post(`/trips/${trip.id}/receipt`, { outcome: 'ACCEPTED' })).status()).toBe(409);
    const fresh = await portalClient(request, PORTAL.freshmart);
    expect((await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED' })).status()).toBe(409);
  });

  test('resolving: the logistics head settles an open discrepancy with a note; an executive cannot; it cannot be settled twice', async ({ request }) => {
    const { trip, anita, vijay } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    expect((await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED_WITH_DISCREPANCY', receivedQty: 10, damagedQty: 2, remarks: '2 wet cartons' })).status()).toBe(200);
    const karthik = await asUser(request, USERS.shipperExec);
    const forbidden = await karthik.post(`/trips/${trip.id}/receipt/resolve`, { note: 'ok' });
    expect(forbidden.status()).toBe(403);
    expect((await errOf(forbidden)).message).toMatch(/logistics head or an approver/);
    const noNote = await anita.post(`/trips/${trip.id}/receipt/resolve`, {});
    expect(noNote.status()).toBe(400);
    expect((await anita.post(`/trips/${trip.id}/receipt/resolve`, { note: 'Credit note issued to the store' })).status()).toBe(200);
    const r = (await tripOf(anita, trip.id)).receipt;
    expect(r).toMatchObject({ discrepancyStatus: 'RESOLVED', resolutionNote: 'Credit note issued to the store', resolvedBy: USERS.shipperHead.name });
    expect((await anita.post(`/trips/${trip.id}/receipt/resolve`, { note: 'again' })).status()).toBe(409);
    // the carrier learns it is resolved, but never sees the shipper's note
    const view = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.receipt;
    expect(view).toMatchObject({ discrepancyStatus: 'RESOLVED' });
    expect(JSON.stringify(view)).not.toContain('Credit note');
    expect((await fresh.get(`/consignee/shipments/${trip.id}`).then((x) => x.text()))).not.toContain('Credit note');
  });

  test('a clean receipt has nothing to resolve; no consignee, wrong state and other shippers are refused', async ({ request }) => {
    const { trip, anita } = await deliveredPortalTrip(request);
    const fresh = await portalClient(request, PORTAL.freshmart);
    expect((await anita.post(`/trips/${trip.id}/receipt/resolve`, { note: 'x' })).status()).toBe(409); // no receipt yet
    expect((await fresh.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED' })).status()).toBe(200);
    const nothing = await anita.post(`/trips/${trip.id}/receipt/resolve`, { note: 'x' });
    expect(nothing.status()).toBe(409);
    expect((await errOf(nothing)).code).toBe('NOTHING_OPEN');
    const meera = await asUser(request, USERS.otherShipper);
    expect((await meera.post(`/trips/${trip.id}/receipt`, { outcome: 'ACCEPTED' })).status()).toBe(404);
    expect((await meera.post(`/trips/${trip.id}/receipt/resolve`, { note: 'x' })).status()).toBe(404);
    expect([401, 403]).toContain((await (await asUser(request, USERS.carrier)).post(`/trips/${trip.id}/receipt`, { outcome: 'ACCEPTED' })).status());
  });

  test('other consignees cannot record the receipt of this shipment; the consignee response carries no money', async ({ request }) => {
    const { trip } = await deliveredPortalTrip(request);
    const metro = await portalClient(request, PORTAL.metro);
    expect((await metro.post(`/consignee/shipments/${trip.id}/receipt`, { outcome: 'ACCEPTED' })).status()).toBe(404);
    const fresh = await portalClient(request, PORTAL.freshmart);
    const body = await (await fresh.get(`/consignee/shipments/${trip.id}`)).text();
    for (const k of ['awardedAmount', 'budget', 'freight', 'invoice']) expect(body).not.toContain(k);
  });
});
