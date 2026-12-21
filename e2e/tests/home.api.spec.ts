import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { integration, refs } from './trips.helpers';
import { deliveredTrip, homeOf, tripOnTheRoad, tripsInView } from './home.helpers';

// Shipper Home counts: GET /insights/home must agree with the lists behind the tiles (GET /trips?view=).
test.describe('Home today counts match the Shipments views', () => {
  test('every count equals the total of its view, and each seeded trip is in the right list', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const moving = await tripOnTheRoad(request, anita, r, 'moving');
    const atRisk = await tripOnTheRoad(request, anita, r, 'at_risk');
    const delayed = await tripOnTheRoad(request, anita, r, 'delayed');
    const delivered = await deliveredTrip(request, anita, r);
    await integration.pod(request, delivered.number, { qrMatched: false });

    const home = await homeOf(anita);
    expect(home.errors).toEqual({});
    const today = home.today!;
    const views = {
      in_transit: await tripsInView(anita, 'in_transit'),
      arriving_today: await tripsInView(anita, 'arriving_today'),
      delayed: await tripsInView(anita, 'delayed'),
      at_risk: await tripsInView(anita, 'at_risk'),
      exceptions: await tripsInView(anita, 'exceptions'),
      pods_pending: await tripsInView(anita, 'pods_pending'),
      late: await tripsInView(anita, 'late'),
      to_award: await tripsInView(anita, 'to_award'),
    };
    expect(today.inTransit).toBe(views.in_transit.total);
    expect(today.arrivingToday).toBe(views.arriving_today.total);
    expect(today.delayed).toBe(views.delayed.total);
    expect(today.atRisk).toBe(views.at_risk.total);
    expect(home.exceptions!.total).toBe(views.exceptions.total);
    expect(today.podsPending).toBe(views.pods_pending.total);
    expect(today.toAward).toBe(views.to_award.total);
    // The "Delayed / at risk" tile links to `late`, which is exactly the two counts together.
    expect(views.late.total).toBe(today.delayed + today.atRisk);

    const numbers = (v: keyof typeof views) => views[v].trips.map((t) => t.number);
    expect(numbers('in_transit')).toEqual(expect.arrayContaining([moving.number, atRisk.number, delayed.number]));
    expect(numbers('delayed')).toContain(delayed.number);
    expect(numbers('delayed')).not.toContain(moving.number);
    expect(numbers('delayed')).not.toContain(atRisk.number);
    expect(numbers('at_risk')).toContain(atRisk.number);
    expect(numbers('at_risk')).not.toContain(moving.number);
    expect(numbers('pods_pending')).toContain(delivered.number);
    expect(numbers('in_transit')).not.toContain(delivered.number); // delivered is no longer on the road
  });

  test('no double counting: moving + delayed in transit + at risk = in transit', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    await tripOnTheRoad(request, anita, r, 'moving');
    await tripOnTheRoad(request, anita, r, 'at_risk');
    await tripOnTheRoad(request, anita, r, 'delayed');

    const { today } = await homeOf(anita);
    const inTransit = await tripsInView(anita, 'in_transit');
    const delayedIds = new Set((await tripsInView(anita, 'delayed')).trips.map((t) => t.id));
    const atRiskIds = new Set((await tripsInView(anita, 'at_risk')).trips.map((t) => t.id));
    // A delayed shipment is never also at risk.
    expect([...delayedIds].filter((id) => atRiskIds.has(id))).toEqual([]);
    const delayedInTransit = inTransit.trips.filter((t) => delayedIds.has(t.id)).length;
    expect(today!.movingAsExpected + delayedInTransit + today!.atRisk).toBeLessThanOrEqual(today!.inTransit);
    expect(today!.movingAsExpected + delayedInTransit + today!.atRisk).toBe(today!.inTransit); // every one lands in exactly one bucket
    expect(today!.movingAsExpected).toBeGreaterThanOrEqual(1);
  });

  test('a delayed trip shows up in exceptions with the DELAYED type and how late it is', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const delayed = await tripOnTheRoad(request, anita, await refs(anita), 'delayed');
    const { exceptions } = await homeOf(anita);
    expect(exceptions!.total).toBeGreaterThanOrEqual(1);
    // The Home card lists only the top rows; the full list is behind "View all".
    const row = exceptions!.items.find((e) => e.number === delayed.number);
    const listed = (await tripsInView(anita, 'exceptions')).trips.map((t) => t.number);
    expect(listed).toContain(delayed.number);
    if (row) {
      expect(row.types[0]).toBe('DELAYED');
      expect(row.delayedByHours).toBeGreaterThan(2);
    } else {
      // Not in the top rows: every row shown is then at least as severe (also delayed, and delayed longer).
      expect(exceptions!.items.length).toBeGreaterThan(0);
      expect(exceptions!.items.every((e) => e.types[0] === 'DELAYED' && (e.delayedByHours ?? 0) >= 3)).toBe(true);
    }
  });

  test('a trip with time to spare is not in the delayed list', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const moving = await tripOnTheRoad(request, anita, await refs(anita), 'moving');
    expect((await tripsInView(anita, 'delayed')).trips.map((t) => t.number)).not.toContain(moving.number);
  });
});

test.describe('Home is private to the company', () => {
  test("another shipper's Home and views never include these trips", async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const delayed = await tripOnTheRoad(request, anita, r, 'delayed');
    const atRisk = await tripOnTheRoad(request, anita, r, 'at_risk');
    const ours = [delayed.number, atRisk.number];

    const meera = await asUser(request, USERS.otherShipper);
    const home = await homeOf(meera);
    for (const n of ours) expect(JSON.stringify(home)).not.toContain(n);
    for (const view of ['in_transit', 'arriving_today', 'delayed', 'at_risk', 'late', 'exceptions', 'pods_pending', 'to_award']) {
      const mine = await tripsInView(meera, view);
      expect(mine.trips.map((t) => t.number).filter((n) => ours.includes(n)), view).toEqual([]);
    }
    // Her own counts follow her own lists, and not Anita's.
    expect(home.today!.inTransit).toBe((await tripsInView(meera, 'in_transit')).total);
    expect(home.today!.delayed).toBe((await tripsInView(meera, 'delayed')).total);
    const anitaHome = await homeOf(anita);
    expect(anitaHome.today!.delayed).toBeGreaterThanOrEqual(1);
    expect(anitaHome.today!.inTransit).toBeGreaterThanOrEqual(2);
  });

  test('a carrier cannot read the shipper Home', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const res = await vijay.get('/insights/home');
    expect(res.status()).toBeGreaterThanOrEqual(401);
    expect(res.status()).toBeLessThan(500);
  });
});

test.describe('Home POD rule: only when uploaded', () => {
  test('a delivered trip with no POD file is not in PODs to review; it appears once the POD is uploaded', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await deliveredTrip(request, anita, r);
    const inView = async () => (await tripsInView(anita, 'pods_pending')).trips.some((t) => t.number === trip.number);
    const podRow = async () =>
      ((await homeOf(anita)).decisions?.items ?? []).find((d) => d.tripId === trip.id && d.group === 'POD');
    expect(await inView(), 'no POD uploaded yet').toBe(false);
    expect(await podRow()).toBeUndefined();
    const before = (await homeOf(anita)).today!.podsPending;
    await integration.pod(request, trip.number, { qrMatched: false });
    expect(await inView()).toBe(true);
    const home = await homeOf(anita);
    expect(home.today!.podsPending).toBe(before + 1);
    expect(home.today!.podsPending).toBe((await tripsInView(anita, 'pods_pending')).total);
    const row = (home.decisions?.items ?? []).find((d) => d.tripId === trip.id && d.group === 'POD');
    if (row) expect(row.waitingSince, 'waiting since the upload, not the delivery').not.toBeNull();
  });
});

test.describe('Home for a shipper with nothing live', () => {
  test('first-time shipper: all counts are zero, no exceptions, no activity, checklist flagged', async ({ request }) => {
    const meera = await asUser(request, USERS.otherShipper);
    const trips = (await (await meera.get('/trips')).json()) as { total: number };
    test.skip(trips.total > 0, 'this company already has shipments in the shared test database');
    const home = await homeOf(meera);
    expect(home.firstTime).toBe(true);
    expect(home.today).toEqual({ inTransit: 0, movingAsExpected: 0, toAward: 0, toAwardClosingToday: 0, arrivingToday: 0, deliveredToday: 0, delayed: 0, atRisk: 0, podsPending: 0 });
    expect(home.exceptions).toEqual({ total: 0, items: [] });
    expect(home.errors).toEqual({});
    for (const view of ['in_transit', 'late', 'exceptions', 'pods_pending']) expect((await tripsInView(meera, view)).total, view).toBe(0);
  });
});
