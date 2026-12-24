import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { bookPune, carrierAccepts, refs, shipperHead, sourcingLane } from './trips.helpers';

const SHOTS = 'test-results/shots';
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const option = (m: ReturnType<typeof lastReply>, name: string | RegExp) => m.getByTestId('assistant-chip').filter({ hasText: name });
const about = (page: Page, text: string) => replies(page).filter({ hasText: text });
const clear = async (request: Parameters<typeof asUser>[0], u: Parameters<typeof asUser>[1]) => (await asUser(request, u)).post('/notifications/read-all');
const ready = async (page: Page, home: string) => {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
  await page.waitForURL(`**${home}`);
};

test.describe('Every update reaches the chat', () => {
  test('shipper: a carrier accepting the contract offer is told in the chat, once, with View details', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    await clear(request, USERS.shipperHead);
    await loginUi(page, USERS.shipperHead, '/');
    await ready(page, '/');
    const trip = await bookPune(anita, r);
    await carrierAccepts(request, trip.number, r.kaveri);
    await expect(page.getByTestId('assistant-unread')).toBeVisible({ timeout: 60_000 });
    await page.getByTestId('assistant-open').click();
    const msg = about(page, trip.number).filter({ hasText: /accepted/ });
    await expect(msg).toHaveCount(1);
    await expect(option(msg, 'View')).toHaveCount(1);
    await page.reload();
    if (await page.getByTestId('assistant-open').isVisible()) await page.getByTestId('assistant-open').click();
    await expect(about(page, trip.number).filter({ hasText: /accepted/ })).toHaveCount(1);
  });

  test('shipper: a quote on a broadcast offers Award, the card opens first, nothing is awarded until Confirm', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    await clear(request, USERS.shipperHead);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar] });
    try {
      await loginUi(page, USERS.shipperHead, '/');
      await ready(page, '/');
      const trip = (await (await lane.book('BROADCAST', { quoteWindowHours: 4 })).json()).trip;
      const vijay = await asUser(request, USERS.carrier);
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000 })).status()).toBe(200);
      await expect(page.getByTestId('assistant-unread')).toBeVisible({ timeout: 60_000 });
      await page.getByTestId('assistant-open').click();
      const msg = about(page, trip.number).filter({ hasText: /quoted/ });
      await expect(msg).toHaveCount(1);
      expect(((await msg.textContent()) ?? '').length).toBeLessThan(90); // one short line
      await page.screenshot({ path: `${SHOTS}/notify-decision-1440.png` });
      await option(msg, /^Award/).click();
      await expect(lastReply(page).getByTestId('assistant-action-card')).toContainText(trip.number);
      const mid = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
      expect(mid.carrier).toBeNull(); // nothing awarded before Confirm
      await (await asUser(request, USERS.carrier)).post('/notifications/read-all'); // so the win comes alone, not in a group
      await lastReply(page).getByTestId('assistant-action-card').getByTestId('assistant-action-confirm').click();
      await expect(lastReply(page).getByTestId('assistant-action-result')).toBeVisible();
      expect(((await (await anita.get(`/trips/${trip.id}`)).json()).trip).carrier).toBe('Kaveri Roadlines');
      // The carrier's chat then says it won and offers Assign truck.
      const ctx = await (page.context().browser()!.newContext());
      const cp = await ctx.newPage();
      await loginUi(cp, USERS.carrier, '/carrier');
      await ready(cp, '/carrier');
      await cp.getByTestId('assistant-open').click();
      const won = about(cp, `Assign truck for ${trip.number}`);
      await expect(won).toHaveCount(1, { timeout: 60_000 });
      await expect(won).toContainText('(suggested)');
      await option(won, /^Assign$/).click();
      await expect(lastReply(cp)).toContainText('Assigned', { timeout: 20_000 });
      await ctx.close();
    } finally {
      await lane.restore();
    }
  });

  test('carrier: three updates at once become one grouped message with per-item buttons, and a refresh does not repeat it', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    await clear(request, USERS.carrier);
    const trips = [await bookPune(anita, r, { weightTonnes: 4.1 }), await bookPune(anita, r, { weightTonnes: 4.2 }), await bookPune(anita, r, { weightTonnes: 4.3 })];
    await loginUi(page, USERS.carrier, '/carrier');
    await ready(page, '/carrier');
    await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 60_000 });
    await page.getByTestId('assistant-open').click();
    const g = about(page, '3 updates');
    await expect(g).toHaveCount(1);
    for (const t of trips) await expect(g).toContainText(t.number);
    await expect(option(g, /^View /)).toHaveCount(3);
    for (const t of trips) await expect(option(g, new RegExp(`^Accept ${t.number}`))).toHaveCount(1);
    await page.screenshot({ path: `${SHOTS}/notify-group-1440.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${SHOTS}/notify-group-390.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.reload();
    if (await page.getByTestId('assistant-open').isVisible()) await page.getByTestId('assistant-open').click();
    await expect(about(page, '3 updates')).toHaveCount(1);
    await expect(page.getByTestId('assistant-unread')).toHaveCount(0);
  });

  test('accounts (cannot answer offers) sees the update but no decision buttons', async ({ page, request }) => {
    const anita = await shipperHead(request);
    await clear(request, USERS.carrierAccounts);
    await loginUi(page, USERS.carrierAccounts, '/carrier');
    await ready(page, '/carrier');
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 4.4 });
    await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 60_000 });
    await page.getByTestId('assistant-open').click();
    const msg = about(page, trip.number);
    await expect(msg).toHaveCount(1);
    await expect(option(msg, /Accept|Pass|Award|Approve|Assign/)).toHaveCount(0);
    await expect(option(msg, 'View')).toHaveCount(1);
  });

  test('many at once: one grouped message, five lines, Show all opens the rest in place', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    await clear(request, USERS.carrier);
    const trips = [];
    for (let k = 0; k < 7; k++) trips.push(await bookPune(anita, r, { weightTonnes: 3 + k / 10 }));
    await loginUi(page, USERS.carrier, '/carrier');
    await ready(page, '/carrier');
    await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 60_000 }); // one message for all
    await page.getByTestId('assistant-open').click();
    const g = about(page, '7 updates');
    await expect(g).toHaveCount(1);
    await expect(option(g, /^View /)).toHaveCount(5);
    await expect(g).toContainText(/Show all \(7\)/);
    await page.screenshot({ path: `${SHOTS}/notify-group-5of7-1440.png` });
    await option(g, /Show all/).click();
    await expect(option(g, /^View /)).toHaveCount(7);
    await expect(about(page, '7 updates')).toHaveCount(1); // opened in place, not a new message
  });
});
