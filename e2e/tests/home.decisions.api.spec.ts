import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { expireQuotes, refs, sourcingLane } from './trips.helpers';
import { homeOf, tripsInView } from './home.helpers';
import { ownShipper } from './own-company.helpers';

type Row = { id: string; group: string; priority: string; title: string; detail: string | null; ref: string; tripId: string | null; amount: number | null; approvalId: string | null; waitingSince: string | null };
type Decisions = { count: number; items: Row[] };

/** Home shows only the top 15 decisions, so look the new rows up by trip id in the response. */
const rowFor = async (client: Awaited<ReturnType<typeof asUser>>, tripId: string, group: string) =>
  ((await homeOf(client)).decisions as Decisions).items.find((d) => d.tripId === tripId && d.group === group);

test.describe('Home "Needs your action": quote stage', () => {
  test('quotes in: a quoted trip is listed with the lowest quote, a link and no approval id', async ({ request }) => {
    const { client: anita } = await ownShipper(request, { setUp: true }); // Home lists only 15 decisions
    const vijay = await asUser(request, USERS.carrier); // Kaveri
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.sai] });
    try {
      const trip = (await (await lane.book('BROADCAST', { quoteWindowHours: 4 })).json()).trip;
      const before = (await homeOf(anita)).decisions as Decisions;
      expect(before.items.find((d) => d.tripId === trip.id)).toBeUndefined(); // nothing quoted yet
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000 })).status()).toBe(200);
      const after = (await homeOf(anita)).decisions as Decisions;
      expect(after.count).toBe(before.count + 1);
      const row = after.items.find((d) => d.tripId === trip.id && d.group === 'QUOTES_IN');
      expect(row, 'a QUOTES_IN row for the trip').toBeTruthy();
      expect(row).toMatchObject({ amount: 18000, approvalId: null, ref: trip.number });
      expect(row!.title).toContain('1 quote');
      expect(row!.title).toContain('Kaveri Roadlines');
      expect(['urgent', 'high']).toContain(row!.priority); // pickup is tomorrow
      expect(row!.waitingSince).not.toBeNull();
      // Another company never sees it.
      const meera = await asUser(request, USERS.otherShipper);
      expect(((await homeOf(meera)).decisions as Decisions | null)?.items.some((d) => d.tripId === trip.id) ?? false).toBe(false);
    } finally {
      await lane.restore();
    }
  });

  test('quotes to award: the tile count equals the to_award list and the trip is in it only once quoted', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const vijay = await asUser(request, USERS.carrier);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.sai] });
    const inList = async (number: string) => (await tripsInView(anita, 'to_award')).trips.some((t) => t.number === number);
    try {
      const trip = (await (await lane.book('BROADCAST', { quoteWindowHours: 4 })).json()).trip;
      expect(await inList(trip.number), 'nothing quoted yet').toBe(false);
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000 })).status()).toBe(200);
      expect(await inList(trip.number)).toBe(true);
      const home = await homeOf(anita);
      expect(home.today!.toAward).toBe((await tripsInView(anita, 'to_award')).total);
      const meera = await asUser(request, USERS.otherShipper);
      expect((await tripsInView(meera, 'to_award')).trips.some((t) => t.number === trip.number)).toBe(false);
    } finally {
      await lane.restore();
    }
  });

  test('expired round: every offer expired with no quote is NO_QUOTES (window closed), never also ALL_PASSED', async ({ request }) => {
    const { client: anita } = await ownShipper(request, { setUp: true }); // Home lists only 15 decisions
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.sai] });
    try {
      const trip = (await (await lane.book('BROADCAST', { quoteWindowHours: 4 })).json()).trip;
      await expireQuotes(request, trip.number);
      const row = await rowFor(anita, trip.id, 'NO_QUOTES');
      expect(row, 'a NO_QUOTES row for the expired round').toBeTruthy();
      expect(row).toMatchObject({ priority: 'urgent', approvalId: null });
      expect(row!.title).toContain('quote window closed');
      expect(row!.title).toContain('0 of 2 carriers quoted');
      expect(await rowFor(anita, trip.id, 'ALL_PASSED')).toBeUndefined();
    } finally {
      await lane.restore();
    }
  });

  test('all carriers passed: the trip is listed as urgent', async ({ request }) => {
    const { client: anita } = await ownShipper(request, { setUp: true }); // Home lists only 15 decisions
    const vijay = await asUser(request, USERS.carrier);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri] });
    try {
      const trip = (await (await lane.book('BROADCAST', { quoteWindowHours: 4 })).json()).trip;
      expect((await vijay.post(`/carrier/loads/${trip.id}/decline`, { reason: 'No truck' })).status()).toBe(200);
      const row = await rowFor(anita, trip.id, 'ALL_PASSED');
      expect(row, 'an ALL_PASSED row for the trip').toBeTruthy();
      expect(row).toMatchObject({ priority: 'urgent', approvalId: null });
      expect(row!.title).toContain('passed');
    } finally {
      await lane.restore();
    }
  });

  test('no quotes: a request closing within 2 hours with nothing quoted is urgent; one with a longer window is not listed', async ({ request }) => {
    const { client: anita } = await ownShipper(request, { setUp: true }); // Home lists only 15 decisions
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.sai] });
    try {
      const soon = (await (await lane.book('BROADCAST', { quoteWindowHours: 1 })).json()).trip;
      const later = (await (await lane.book('BROADCAST', { quoteWindowHours: 6 })).json()).trip;
      const row = await rowFor(anita, soon.id, 'NO_QUOTES');
      expect(row, 'a NO_QUOTES row for the trip').toBeTruthy();
      expect(row).toMatchObject({ priority: 'urgent', approvalId: null });
      expect(row!.title).toContain('0 of 2 carriers quoted');
      expect(await rowFor(anita, later.id, 'NO_QUOTES')).toBeUndefined();
    } finally {
      await lane.restore();
    }
  });
});
