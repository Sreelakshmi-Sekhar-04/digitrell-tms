import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { assignedTrip, deliveryCode, freshFleet } from './lr.helpers';
import { bookPune, carrierPasses, refs, setPolicy, shipperHead } from './trips.helpers';

type N = { id: string; kind: string; tripId: string | null; title: string; body?: string | null };
type Client = Awaited<ReturnType<typeof asUser>>;
const notices = async (c: Client, tripId: string) =>
  ((await (await c.get('/notifications')).json()).notifications as N[]).filter((n) => n.tripId === tripId);
const kinds = (l: N[]) => l.map((n) => n.kind).sort();
const text = (l: N[]) => l.map((n) => `${n.title} ${n.body ?? ''}`).join(' | ');
const eta = () => new Date(Date.now() + 86400_000).toISOString();

test.describe('Two-way trip notifications API', () => {
  test('award to paid: each side gets exactly its notices, short, with no internal data', async ({ request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const vijay = await asUser(request, USERS.carrier);
    const divya = await asUser(request, USERS.carrierTraffic);
    const suresh = await asUser(request, USERS.carrierAccounts);
    const northstar = await asUser(request, USERS.otherCarrier);
    const trip = await assignedTrip(request, anita, await refs(anita));

    // Assigned: the shipper hears truck and driver, not the driver's phone.
    let s = await notices(anita, trip.id);
    const truck = s.find((n) => n.kind === 'TRUCK_ASSIGNED')!;
    expect(truck.title).toMatch(new RegExp(`^${trip.number} truck assigned: `));
    expect(truck.body).toContain(`Driver ${trip.driver.name}`);
    expect(truck.body).not.toMatch(/\d{5} ?\d{5}/);

    const lrNumber = (await (await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).json()).lrNumber as string;
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP', location: 'Chakan' })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'LOADED', eta: eta() })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'LOCATION', location: 'Solapur' })).status()).toBe(200); // a ping is not news
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: 10, damagedQty: 0, otp: await deliveryCode(request, trip.id) })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/pod`, { lrNumber, photoUrl: 'https://example.test/pod.jpg' })).status()).toBe(200);
    const inv = await (await vijay.post(`/carrier/loads/${trip.id}/invoice`, {})).json();
    expect(inv.sent).toBe(true);
    expect((await anita.post(`/trips/${trip.id}/invoice/approve`)).status()).toBe(200);
    expect((await anita.post(`/trips/${trip.id}/invoice/pay`, { mode: 'UPI', reference: `UPI-${Date.now()}` })).status()).toBe(200);

    s = await notices(anita, trip.id);
    expect(kinds(s)).toEqual(
      // DELIVERY_CODE: no SMS gateway in tests, so the shipper is told the code could not be sent.
      ['DELIVERED', 'DELIVERY_CODE', 'IN_TRANSIT', 'INVOICE_RECEIVED', 'LR_ISSUED', 'OFFER_ACCEPTED', 'POD_AUTO_ACCEPTED', 'POD_UPLOADED', 'REACHED_DROP', 'REACHED_PICKUP', 'TRUCK_ASSIGNED'].sort(),
    );
    expect(s.find((n) => n.kind === 'LR_ISSUED')!.title).toBe(`${trip.number} LR issued: ${lrNumber}`);
    expect(s.find((n) => n.kind === 'INVOICE_RECEIVED')!.title).toContain(inv.number);

    // The carrier hears the shipper's decisions, once each, and the same for every user of the company.
    const c = await notices(vijay, trip.id);
    expect(kinds(c)).toEqual(expect.arrayContaining(['POD_ACCEPTED', 'INVOICE_APPROVED', 'INVOICE_PAID']));
    for (const k of ['POD_ACCEPTED', 'INVOICE_APPROVED', 'INVOICE_PAID']) expect(c.filter((n) => n.kind === k)).toHaveLength(1);
    expect(kinds(await notices(suresh, trip.id))).toEqual(kinds(c));

    // Short titles, and nothing internal crosses over.
    for (const n of [...s, ...c]) expect(n.title.length, n.title).toBeLessThanOrEqual(70 + 30); // routine lines may carry an amount or name
    for (const n of s.filter((x) => x.kind !== 'OFFER_ACCEPTED')) expect(n.title.length, n.title).toBeLessThanOrEqual(70);
    expect(text(s)).not.toMatch(/margin|advance|budget|Deccan|NorthStar/i);
    expect(text(c)).not.toMatch(/budget|margin|Deccan|NorthStar|Sunrise.*quote/i);
    // A carrier that lost the race hears only that its offer was withdrawn, none of the new trip updates.
    expect(kinds(await notices(northstar, trip.id)).filter((k) => k !== 'OFFER_WITHDRAWN')).toEqual([]);
  });

  test('delay, problem with a fix, resume and a changed truck reach the shipper', async ({ request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const divya = await asUser(request, USERS.carrierTraffic);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const f2 = await freshFleet(request);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f2.truck.id, driverId: f2.driver.id })).status()).toBe(200);
    await vijay.post(`/carrier/loads/${trip.id}/lr`, {});
    await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' });
    await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'LOADED', eta: eta() });
    const delay = await divya.post(`/carrier/loads/${trip.id}/exceptions`, { kind: 'DELAY', description: 'Traffic near Solapur' });
    expect(delay.status(), await delay.text()).toBe(201);
    const rep = await divya.post(`/carrier/loads/${trip.id}/exceptions`, { kind: 'BREAKDOWN', description: 'Clutch failure' });
    const exId = (await rep.json()).exceptionId as string;
    expect((await divya.post(`/carrier/exceptions/${exId}/proposal`, { fix: 'REPAIR', label: 'Roadside repair', payer: 'CARRIER', newEta: eta() })).status()).toBe(200);
    expect((await divya.post(`/carrier/exceptions/${exId}/resolve`, {})).status()).toBe(200);

    const s = await notices(anita, trip.id);
    expect(kinds(s)).toEqual(
      expect.arrayContaining(['TRUCK_ASSIGNED', 'TRUCK_CHANGED', 'TRIP_DELAYED', 'TRIP_ON_HOLD', 'FIX_PROPOSED', 'TRIP_RESUMED']),
    );
    expect(s.filter((n) => n.kind === 'TRUCK_CHANGED')).toHaveLength(1);
    expect(s.find((n) => n.kind === 'TRIP_DELAYED')!.body).toBe('Traffic near Solapur');
  });

  test('cancel and edit reach the carrier holding the offer; a pass reaches the shipper', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    // Open offer held by Kaveri: a weight change goes to it, notes stay internal, then the shipper cancels.
    const vijay = await asUser(request, USERS.carrier);
    const open = await bookPune(anita, r);
    expect(open.offeredTo.id).toBeTruthy();
    expect((await anita.patch(`/trips/${open.id}`, { weightTonnes: 12 })).status()).toBe(200);
    expect((await anita.patch(`/trips/${open.id}`, { notes: 'internal note only' })).status()).toBe(200);
    expect((await anita.post(`/trips/${open.id}/cancel`, { reason: 'ORDER_CANCELLED', note: 'Buyer postponed' })).status()).toBe(200);
    const d = await notices(vijay, open.id);
    expect(kinds(d)).toEqual(expect.arrayContaining(['BOOKING_EDITED', 'TRIP_CANCELLED']));
    expect(d.filter((n) => n.kind === 'BOOKING_EDITED')).toHaveLength(1);
    expect(text(d)).not.toMatch(/internal note|budget/i);

    // A pass reaches the shipper.
    const passed = await bookPune(anita, r);
    expect((await carrierPasses(request, passed.number, passed.offeredTo.id, 'No truck free')).status()).toBe(200);
    const p = (await notices(anita, passed.id)).find((n) => n.kind === 'OFFER_PASSED');
    expect(p?.title).toContain(`passed on ${passed.number}`);
    expect(p?.body).toBe('No truck free');

    // Awarded trip: a receiver contact change reaches the winner.
    const trip = await assignedTrip(request, anita, r);
    expect((await anita.patch(`/trips/${trip.id}`, { receiverContact: 'Ravi 9876501234' })).status()).toBe(200);
    const c = await notices(vijay, trip.id);
    expect(c.filter((n) => n.kind === 'BOOKING_EDITED')).toHaveLength(1);
    expect(c.find((n) => n.kind === 'BOOKING_EDITED')!.title).toBe(`${trip.number} booking changed: receiver contact`);
  });
});
