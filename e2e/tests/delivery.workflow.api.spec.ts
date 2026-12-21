import { expect, test } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser } from './helpers';
import { BOOKED, deliveryCode, deliveryLinkToken, deliverySms, loadedTrip } from './lr.helpers';
import { refs, shipperHead } from './trips.helpers';

// Delivery workflow at the drop: consignee code and link, partial or damaged delivery, refusal and the shipper's decision.

type Client = Awaited<ReturnType<typeof asUser>>;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const photo = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG });
const load = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load;
const shipperTrip = async (c: Client, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;
const errCode = async (res: { json(): Promise<any> }) => (await res.json()).error.code;

async function atDrop(request: import('@playwright/test').APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await loadedTrip(request, anita, await refs(anita));
  const divya = await asUser(request, USERS.carrierTraffic);
  expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
  return { anita, divya, vijay: await asUser(request, USERS.carrier), trip };
}

test.describe('Delivery workflow API', () => {
  test('normal delivery: code by SMS to the consignee only, verified before Delivered, then a clean POD is accepted', async ({ request }) => {
    const { anita, divya, vijay, trip } = await atDrop(request);
    const sms = await deliverySms(request, trip.id);
    expect(sms).toMatch(/delivery code \d{6}/);
    expect(sms).toContain('/deliver/');
    const otp = await deliveryCode(request, trip.id);
    // The carrier sees status only, never the code or the SMS.
    const mine = (await load(vijay, trip.id)).execution;
    expect(mine.deliveryCode).not.toHaveProperty('devSms');
    expect(JSON.stringify(mine.deliveryCode)).not.toContain(otp);
    // Quantities must add up to the packages booked.
    const off = await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED - 1, damagedQty: 0, otp });
    expect(off.status()).toBe(400);
    expect((await off.json()).error.fields).toHaveProperty('shortQty');
    expect((await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp })).status()).toBe(200);
    const t = await shipperTrip(anita, trip.id);
    expect(t.status).toBe('DELIVERED');
    expect(t.delivery).toMatchObject({ goodQty: BOOKED, damagedQty: 0, shortQty: 0, confirmedBy: 'OTP', booked: BOOKED });
    expect(t.deliveryCode).toMatchObject({ confirmedBy: 'OTP', devSms: null });
    // An unknown link is refused.
    expect((await request.get(`${API_URL}/delivery-links/${'x'.repeat(32)}`)).status()).toBe(404);
    // Verifying the code did not accept any POD; the signed LR comes next and is accepted by rule when clean.
    expect(t.pod.accepted).toBe(false);
    expect((await divya.post(`/carrier/loads/${trip.id}/pod`, { lrNumber: trip.lrNumber })).status()).toBe(200);
    expect((await shipperTrip(anita, trip.id)).status).toBe('POD_RECEIVED');
  });

  test('partial delivery through the consignee link: counts, remarks and photos; POD flagged for review; invoice blocked', async ({ request }) => {
    const { anita, divya, vijay, trip } = await atDrop(request);
    const token = await deliveryLinkToken(request, trip.id);
    // No login: the consignee opens the link. No prices.
    const info = await request.get(`${API_URL}/delivery-links/${token}`);
    expect(info.status()).toBe(200);
    const body = await info.json();
    expect(body).toMatchObject({ number: trip.number, booked: BOOKED, lrNumber: trip.lrNumber });
    expect(JSON.stringify(body)).not.toMatch(/amount|rate|freight|budget/i);
    // Counts must add up; then good 7, damaged 1, missing 2 with a photo and remarks.
    const off = await request.post(`${API_URL}/delivery-links/${token}/confirm`, { data: { goodQty: 7, damagedQty: 1, shortQty: 0 } });
    expect(off.status()).toBe(400);
    const ok = await request.post(`${API_URL}/delivery-links/${token}/confirm`, {
      multipart: { goodQty: '7', damagedQty: '1', shortQty: '2', remarks: 'One carton wet, two short', photos: photo('wet.png') },
    });
    expect(ok.status(), await ok.text()).toBe(200);
    const t = await shipperTrip(anita, trip.id);
    expect(t.status).toBe('DELIVERED');
    expect(t.delivery).toMatchObject({ goodQty: 7, damagedQty: 1, shortQty: 2, consigneeRemarks: 'One carton wet, two short', confirmedBy: 'CONSIGNEE_LINK' });
    expect(t.deliveryPhotos).toHaveLength(1);
    expect(t.deliveryPhotos[0].kind).toBe('CONSIGNEE');
    // One use only.
    expect((await request.get(`${API_URL}/delivery-links/${token}`)).status()).toBe(404);
    // Photos: the shipper and this carrier can open them; another carrier or shipper cannot.
    const pid = t.deliveryPhotos[0].id;
    const view = await anita.get(`/trips/${trip.id}/delivery-photos/${pid}`);
    expect(view.status()).toBe(200);
    expect(view.headers()['content-type']).toContain('image/png');
    expect((await vijay.get(`/carrier/loads/${trip.id}/delivery-photos/${pid}`)).status()).toBe(200);
    expect((await (await asUser(request, USERS.otherCarrier)).get(`/carrier/loads/${trip.id}/delivery-photos/${pid}`)).status()).toBe(404);
    expect((await (await asUser(request, USERS.otherShipper)).get(`/trips/${trip.id}/delivery-photos/${pid}`)).status()).toBe(404);
    // The driver uploads the signed LR (right number): still not accepted by rule, the shipper reviews it.
    expect((await divya.post(`/carrier/loads/${trip.id}/pod`, { lrNumber: trip.lrNumber })).status()).toBe(200);
    expect((await shipperTrip(anita, trip.id)).status).toBe('DELIVERED');
    expect((await vijay.post(`/carrier/loads/${trip.id}/invoice`, {})).status()).toBe(409); // no invoice before review
    // The shipper raises a shortage claim against the carrier (existing claims).
    const claim = await anita.post(`/trips/${trip.id}/claims`, { kind: 'SHORTAGE', qty: 2, unitValue: 1500, description: '2 cartons short at delivery' });
    expect(claim.status(), await claim.text()).toBe(201);
  });

  test('wrong codes are limited, the code is never accepted twice, and no carrier path skips it', async ({ request }) => {
    const { anita, divya, trip } = await atDrop(request);
    const otp = await deliveryCode(request, trip.id);
    const wrong = otp === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++)
      expect((await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp: wrong })).status()).toBe(400);
    // Locked: even the right code is refused until a new one is sent.
    const locked = await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp });
    expect(locked.status()).toBe(409);
    expect(await errCode(locked)).toBe('DELIVERY_CODE_LOCKED');
    expect((await shipperTrip(anita, trip.id)).deliveryCode.locked).toBe(true);
    // The shipper cannot use carrier routes, and the carrier cannot confirm receipt on the shipper's behalf.
    expect((await anita.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp })).status()).toBe(403);
    expect((await divya.post(`/trips/${trip.id}/delivery-code/confirm`, { note: 'driver says ok' })).status()).toBe(403);
    expect((await (await asUser(request, USERS.otherShipper)).post(`/trips/${trip.id}/delivery-code/resend`, {})).status()).toBe(404);
    expect((await shipperTrip(anita, trip.id)).status).toBe('IN_TRANSIT');
  });

  test('refusal: on hold with reason and photos, nothing delivered; shipper decides; redelivery needs a new code', async ({ request }) => {
    const { anita, divya, vijay, trip } = await atDrop(request);
    const oldToken = await deliveryLinkToken(request, trip.id);
    const oldOtp = await deliveryCode(request, trip.id);
    // Reason is required; the shipper cannot record it on the carrier's behalf.
    const missing = await divya.post(`/carrier/loads/${trip.id}/refused`, { category: 'DAMAGED' });
    expect(missing.status()).toBe(400);
    expect((await missing.json()).error.fields).toHaveProperty('reason');
    expect((await anita.post(`/carrier/loads/${trip.id}/refused`, { category: 'DAMAGED', reason: 'x' })).status()).toBe(403);
    const res = await request.post(`${API_URL}/carrier/loads/${trip.id}/refused`, {
      headers: { Authorization: `Bearer ${await apiToken(request)}` },
      multipart: { category: 'DAMAGED', reason: 'Cartons crushed, consignee will not sign', remarks: 'Photos of the stack', photos: photo('crushed.png') },
    });
    expect(res.status(), await res.text()).toBe(200);
    let t = await shipperTrip(anita, trip.id);
    expect(t.status).toBe('ON_HOLD');
    expect(t.delivery).toBeNull();
    expect(t.exception).toMatchObject({ kind: 'REFUSED', status: 'OPEN' });
    expect(t.exception.description).toContain('Cartons crushed');
    expect(t.deliveryPhotos.map((p: { kind: string }) => p.kind)).toEqual(['REFUSAL']);
    expect(t.activity.some((a: { action: string }) => a.action === 'DELIVERY_REFUSED')).toBe(true);
    // The old code and link no longer work; the carrier cannot deliver, propose a fix or resume.
    expect((await request.get(`${API_URL}/delivery-links/${oldToken}`)).status()).toBe(404);
    expect((await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp: oldOtp })).status()).toBe(409);
    const v = await load(vijay, trip.id);
    expect(v).toMatchObject({ label: 'Delivery refused', group: 'waiting' });
    expect(await errCode(await divya.post(`/carrier/exceptions/${t.exception.id}/resolve`, {}))).toBe('SHIPPER_DECIDES');
    // Only the shipper decides; a bad decision is refused; HOLD keeps it on hold.
    expect((await divya.post(`/trips/${trip.id}/refusal/decide`, { decision: 'REDELIVER' })).status()).toBe(403);
    expect((await anita.post(`/trips/${trip.id}/refusal/decide`, { decision: 'BURN' })).status()).toBe(400);
    expect((await anita.post(`/trips/${trip.id}/refusal/decide`, { decision: 'HOLD', note: 'Talking to the consignee' })).status()).toBe(200);
    expect((await shipperTrip(anita, trip.id)).status).toBe('ON_HOLD');
    // Deliver again: back in transit; Reached drop is due again and sends a new code.
    expect((await anita.post(`/trips/${trip.id}/refusal/decide`, { decision: 'REDELIVER', note: 'Consignee accepts tomorrow' })).status()).toBe(200);
    t = await shipperTrip(anita, trip.id);
    expect(t.status).toBe('IN_TRANSIT');
    expect(t.deliveryCode).toBeNull();
    expect((await anita.post(`/trips/${trip.id}/refusal/decide`, { decision: 'HOLD' })).status()).toBe(409);
    expect((await load(vijay, trip.id)).execution.tracking.reachedDrop).toBe(false);
    expect((await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp: oldOtp })).status()).toBe(409);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
    const otp = await deliveryCode(request, trip.id);
    expect((await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: BOOKED, damagedQty: 0, otp })).status()).toBe(200);
    expect((await shipperTrip(anita, trip.id)).status).toBe('DELIVERED');
  });

  test('return to consignor: the code goes to the consignor', async ({ request }) => {
    const { anita, divya, trip } = await atDrop(request);
    expect((await divya.post(`/carrier/loads/${trip.id}/refused`, { category: 'NOT_ORDERED', reason: 'Order cancelled by the buyer' })).status()).toBe(200);
    expect((await anita.post(`/trips/${trip.id}/refusal/decide`, { decision: 'RETURN' })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
    expect((await shipperTrip(anita, trip.id)).deliveryCode).toMatchObject({ recipient: 'CONSIGNOR' });
  });
});

async function apiToken(request: import('@playwright/test').APIRequestContext) {
  const res = await request.post(`${API_URL}/auth/login`, { data: USERS.carrierTraffic });
  return (await res.json()).token as string;
}
