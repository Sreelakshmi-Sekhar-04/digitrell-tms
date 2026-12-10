import { test, expect } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { PNG, PUNE_TRUCK, driveToDelivery, freshConsignee, freshDriver, tripFor } from './field.helpers';
import { bookPune, refs } from './trips.helpers';

const SECRET = /^(amount|rate|rates|budget|freight|price|cost|costs|invoice|invoices|tariff|quote|quotes|notes|internalNotes|advance|advances|payable|charges)$|(Amount|Rate|Cost|Price|Budget|Freight)$/;
function secretKeys(v: unknown, path = ''): string[] {
  if (Array.isArray(v)) return v.flatMap((x, i) => secretKeys(x, `${path}[${i}]`));
  if (v && typeof v === 'object')
    return Object.entries(v).flatMap(([k, x]) => [...(SECRET.test(k) ? [`${path}.${k}`] : []), ...secretKeys(x, `${path}.${k}`)]);
  return [];
}

test.describe('Consignee master', () => {
  test('only name and mobile are required, and duplicates by name, email or phone are refused', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const bad = await anita.post('/consignees', { city: 'Pune' });
    expect(bad.status()).toBe(400);
    expect(Object.keys((await bad.json()).error.fields)).toEqual(expect.arrayContaining(['name', 'mobile']));

    const tag = uniq();
    const mobile = `9${String(Date.now()).slice(-9)}`;
    const email = `dup.${tag}@receiver.test`;
    const first = await anita.post('/consignees', { name: `Ganesh Traders ${tag}`, mobile, email });
    expect(first.status(), await first.text()).toBe(201);
    const c = (await first.json()).consignee;
    expect(c.code).toMatch(/^CN-\d+$/);

    // Same name with different case and punctuation.
    const byName = await anita.post('/consignees', { name: `ganesh  traders. ${tag.toUpperCase()}`, mobile: '9000000001' });
    expect(byName.status()).toBe(409);
    expect((await byName.json()).error.fields).toHaveProperty('name');
    const byEmail = await anita.post('/consignees', { name: `Other ${tag}`, mobile: '9000000002', email: email.toUpperCase() });
    expect(byEmail.status()).toBe(409);
    expect((await byEmail.json()).error.fields).toHaveProperty('email');
    const byPhone = await anita.post('/consignees', { name: `Third ${tag}`, mobile });
    expect(byPhone.status()).toBe(409);
    expect((await byPhone.json()).error.fields).toHaveProperty('mobile');

    // Another shipper may use the same details: duplicates are per company.
    const meera = await asUser(request, USERS.otherShipper);
    expect((await meera.post('/consignees', { name: `Ganesh Traders ${tag}`, mobile })).status()).toBe(201);

    // Search by name, code or phone.
    for (const q of [tag, c.code, mobile.slice(-6)]) {
      const list = (await (await anita.get(`/consignees?q=${encodeURIComponent(q)}`)).json()).consignees;
      expect(list.map((x: { id: string }) => x.id), q).toContain(c.id);
    }
  });

  test('any desk user can add consignees, but only the logistics head manages logins', async ({ request }) => {
    const karthik = await asUser(request, USERS.shipperExec);
    const c = await freshConsignee(request, { client: karthik });
    const res = await karthik.post(`/consignees/${c.id}/login`, { email: `x.${uniq()}@receiver.test` });
    expect(res.status()).toBe(403);
  });

  test('deactivating a consignee ends its login at once', async ({ request }) => {
    const c = await freshConsignee(request, { login: true });
    expect((await c.app!.get('/consignee/me')).status()).toBe(200);
    const anita = await asUser(request, USERS.shipperHead);
    expect((await anita.patch(`/consignees/${c.id}`, { isActive: false })).status()).toBe(200);
    expect([401, 403]).toContain((await c.app!.get('/consignee/me')).status());
    // An inactive consignee cannot be chosen on a booking.
    const r = await refs(anita);
    const book = await anita.post('/bookings', { pickupAddressId: r.chakan, dropAddressId: r.medchal, pickupDate: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10), truckType: PUNE_TRUCK, materials: [{ name: 'Spices', packageQty: 1, packageUnit: 'Cartons' }], weightTonnes: 5, consigneeId: c.id });
    expect(book.status()).toBe(400);
  });
});

test.describe('Consignee on bookings', () => {
  test('a booking carries the consignee; a change needs a reason, is audited and moves visibility', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const first = await freshConsignee(request, { login: true });
    const second = await freshConsignee(request, { login: true });
    const trip = await bookPune(anita, await refs(anita), { truckType: PUNE_TRUCK, consigneeId: first.id });

    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.consignee).toMatchObject({ id: first.id, code: first.code, name: first.name });
    expect((await first.app!.get(`/consignee/shipments/${trip.id}`)).status()).toBe(200);

    expect((await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: second.id })).status()).toBe(400);
    const ok = await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: second.id, reason: 'Receiving moved' });
    expect(ok.status(), await ok.text()).toBe(200);

    const after = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(after.consignee.id).toBe(second.id);
    const change = after.activity.find((a: { action: string }) => a.action === 'CONSIGNEE_REASSIGNED');
    expect(change).toBeTruthy();
    expect(change.text).toContain(first.name);

    expect((await first.app!.get(`/consignee/shipments/${trip.id}`)).status()).toBe(404);
    expect((await second.app!.get(`/consignee/shipments/${trip.id}`)).status()).toBe(200);
    const notes = (await (await first.app!.get('/notifications')).json()).notifications;
    expect(notes.some((n: { tripId: string }) => n.tripId === trip.id)).toBe(true);
  });

  test("another company's consignee cannot be used or seen", async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const theirs = await freshConsignee(request, { client: meera });
    expect((await anita.get(`/consignees/${theirs.id}`)).status()).toBe(404);
    expect((await anita.patch(`/consignees/${theirs.id}`, { name: 'Hijack' })).status()).toBe(404);
    const r = await refs(anita);
    const res = await anita.post('/bookings', { pickupAddressId: r.chakan, dropAddressId: r.medchal, pickupDate: new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10), truckType: PUNE_TRUCK, materials: [{ name: 'Spices', packageQty: 1, packageUnit: 'Cartons' }], weightTonnes: 5, consigneeId: theirs.id });
    expect(res.status()).toBe(400);
  });
});

test.describe('Consignee app API', () => {
  test('readiness, then receipt confirmation separate from the driver delivery, with photos and full audit', async ({ request }) => {
    const c = await freshConsignee(request, { login: true });
    const d = await freshDriver(request);
    const trip = await tripFor(request, d.id, { consigneeId: c.id, lr: true });

    const list = await (await c.app!.get('/consignee/shipments')).json();
    const card = list.shipments.find((s: { id: string }) => s.id === trip.id);
    expect(card).toBeTruthy();
    expect(secretKeys(list)).toEqual([]);

    const detail = await (await c.app!.get(`/consignee/shipments/${trip.id}`)).json();
    expect(secretKeys(detail)).toEqual([]);
    expect(detail.shipment.canMarkReady).toBe(true);
    expect(detail.shipment.canConfirm).toBe(false);

    // Cannot confirm before the truck arrives.
    expect((await c.app!.post(`/consignee/shipments/${trip.id}/confirm`, { receivedQty: 10, decision: 'ACCEPTED' })).status()).toBe(409);
    expect((await c.app!.post(`/consignee/shipments/${trip.id}/ready`, { note: 'Dock 3 free after 2 pm' })).status()).toBe(200);

    await driveToDelivery(d.app, trip.id);
    const notes = (await (await c.app!.get('/notifications')).json()).notifications;
    expect(notes.some((n: { tripId: string }) => n.tripId === trip.id)).toBe(true);

    // The driver's delivery does not confirm receipt for the consignee.
    const mid = (await (await c.app!.get(`/consignee/shipments/${trip.id}`)).json()).shipment;
    expect(mid.canConfirm).toBe(true);
    expect(mid.receipt.confirmedAt).toBeNull();
    expect(mid.bucket).toBe('PENDING_CONFIRMATION');

    const photo = await c.app!.form(`/consignee/shipments/${trip.id}/photos`, {}, PNG);
    expect(photo.status(), await photo.text()).toBe(201);

    // Shortage and damage need remarks; a time in the future is refused; a rejection needs a reason.
    expect((await c.app!.post(`/consignee/shipments/${trip.id}/confirm`, { receivedQty: 8, shortageQty: 2, decision: 'ACCEPTED' })).status()).toBe(400);
    expect((await c.app!.post(`/consignee/shipments/${trip.id}/confirm`, { receivedQty: 10, decision: 'ACCEPTED', receivedAt: new Date(Date.now() + 3600_000).toISOString() })).status()).toBe(400);
    expect((await c.app!.post(`/consignee/shipments/${trip.id}/confirm`, { receivedQty: 10, decision: 'REJECTED' })).status()).toBe(400);

    const ok = await c.app!.post(`/consignee/shipments/${trip.id}/confirm`, { receivedQty: 8, shortageQty: 1, damagedQty: 1, remarks: 'One carton short, one crushed', decision: 'ACCEPTED' });
    expect(ok.status(), await ok.text()).toBe(200);
    // Once only.
    expect((await c.app!.post(`/consignee/shipments/${trip.id}/confirm`, { receivedQty: 10, decision: 'ACCEPTED' })).status()).toBe(409);

    // The shipper desk sees the receipt and the audit trail.
    const anita = await asUser(request, USERS.shipperHead);
    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t.consigneeReceipt).toMatchObject({ receivedQty: 8, shortageQty: 1, damagedQty: 1, decision: 'ACCEPTED', readinessNote: 'Dock 3 free after 2 pm' });
    expect(t.consigneeReceipt.photos).toHaveLength(1);
    expect((await anita.get(`/trips/${trip.id}/receipt/photos/${t.consigneeReceipt.photos[0].id}`)).status()).toBe(200);
    const actions = t.activity.map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['CONSIGNEE_READY', 'CONSIGNEE_CONFIRMED']));

    // It moves to Delivery History, and the consignee can no longer be changed.
    const history = (await (await c.app!.get('/consignee/shipments?scope=history')).json()).shipments.map((s: { id: string }) => s.id);
    expect(history).toContain(trip.id);
    expect((await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: null, reason: 'x' })).status()).toBe(409);
  });

  test('a consignee sees only shipments addressed to it', async ({ request }) => {
    const a = await freshConsignee(request, { login: true });
    const b = await freshConsignee(request, { login: true });
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita), { truckType: PUNE_TRUCK, consigneeId: a.id });
    const bList = (await (await b.app!.get('/consignee/shipments')).json()).shipments.map((s: { id: string }) => s.id);
    expect(bList).not.toContain(trip.id);
    expect((await b.app!.get(`/consignee/shipments/${trip.id}`)).status()).toBe(404);
    expect((await b.app!.post(`/consignee/shipments/${trip.id}/ready`, {})).status()).toBe(404);
  });
});
