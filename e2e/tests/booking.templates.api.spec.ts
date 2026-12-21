import { expect, test } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { book, refs } from './trips.helpers';

/**
 * Templates for a new booking: GET /bookings/recent (web) and /assistant/guide/booking-templates (chat) list past
 * shipments to repeat; GET /bookings/suggestions lists the usual goods, routes and time. Cancelled shipments are never
 * offered, a search finds a shipment by reference or goods, and another company's shipments are never seen.
 */
type Template = { number: string; material: string; carrierName: string | null; sourcingMode: string | null; usualTime: string | null; times: number };

test.describe('Booking templates and suggestions (API)', () => {
  test('a search finds a shipment by reference and goods; a cancelled one is never a template', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const kept = `Template oil ${uniq()}`;
    const gone = `Cancelled oil ${uniq()}`;
    const a = await book(anita, r, { materials: [{ name: kept, packageQty: 12, packageUnit: 'Drums' }] });
    const b = await book(anita, r, { materials: [{ name: gone, packageQty: 12, packageUnit: 'Drums' }] });
    expect((await anita.post(`/trips/${b.id}/cancel`, { reason: 'ORDER_CANCELLED' })).status()).toBe(200);

    const byGoods = (await (await anita.get(`/bookings/recent?q=${encodeURIComponent(kept)}`)).json()) as { recent: Template[] };
    expect(byGoods.recent.map((t) => t.number)).toEqual([a.number]);
    expect(byGoods.recent[0]!.usualTime).toMatch(/^\d{2}:\d{2}$/);
    const byRef = (await (await anita.get(`/bookings/recent?q=${a.number}`)).json()) as { recent: Template[] };
    expect(byRef.recent[0]!.number).toBe(a.number);
    // The cancelled one is not offered, on the web or in the chat.
    expect(((await (await anita.get(`/bookings/recent?q=${encodeURIComponent(gone)}`)).json()) as { recent: Template[] }).recent).toEqual([]);
    const chat = (await (await anita.get(`/assistant/guide/booking-templates?q=${encodeURIComponent(gone)}`)).json()) as { recent: unknown[] };
    expect(chat.recent).toEqual([]);
    const chatKept = (await (await anita.get(`/assistant/guide/booking-templates?q=${encodeURIComponent(kept)}`)).json()) as {
      recent: { card: { number: string; goods: string; route: string }; values: Record<string, unknown> }[];
    };
    expect(chatKept.recent[0]!.card.number).toBe(a.number);
    // The chat never shows the packages of a past trip; they are only booked again.
    expect(chatKept.recent[0]!.card.goods).not.toContain('drums');
    // A template never carries a date or time: those are always fresh.
    expect(chatKept.recent[0]!.values).not.toHaveProperty('pickupDate');
    expect(chatKept.recent[0]!.values).not.toHaveProperty('reportingAt');
  });

  test('limit and the default of three; another company sees none of them', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const t = await book(anita, r, { materials: [{ name: `Limit test ${uniq()}`, packageQty: 3, packageUnit: 'Bags' }] });
    expect(((await (await anita.get('/bookings/recent')).json()) as { recent: Template[] }).recent.length).toBeLessThanOrEqual(3);
    const many = (await (await anita.get('/bookings/recent?limit=12')).json()) as { recent: Template[] };
    expect(many.recent.length).toBeGreaterThan(1);
    expect(many.recent.length).toBeLessThanOrEqual(12);
    const meera = await asUser(request, USERS.otherShipper);
    expect(((await (await meera.get(`/bookings/recent?q=${t.number}`)).json()) as { recent: Template[] }).recent).toEqual([]);
  });

  test('suggestions: usual goods, routes and time from the shipper’s own history', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    await book(anita, await refs(anita));
    const s = (await (await anita.get('/bookings/suggestions')).json()) as {
      goods: { material: string; times: number }[];
      routes: { pickupName: string; dropName: string; times: number }[];
      usualTime: string | null;
    };
    expect(s.goods.length).toBeGreaterThan(0);
    expect(s.routes.length).toBeGreaterThan(0);
    expect(s.routes.some((x) => x.pickupName === 'Ambattur DC' && x.dropName === 'Hosur Plant')).toBe(true);
    expect(s.usualTime).toMatch(/^\d{2}:\d{2}$/);
    // Most used first.
    for (let i = 1; i < s.goods.length; i++) expect(s.goods[i - 1]!.times).toBeGreaterThanOrEqual(s.goods[i]!.times);
  });
});
