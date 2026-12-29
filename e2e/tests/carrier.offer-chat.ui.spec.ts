import type { APIRequestContext, Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { offered } from './chat.helpers';
import { onlyTheseTrucks } from './own-company.helpers';
import { bookPune, carrierAccepts, refs, shipperHead, sourcingLane } from './trips.helpers';
import { retireTestFleets } from './driver.notify.helpers';

const SHOTS = 'test-results/shots';
const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const docs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };

const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const offerMsg = (page: Page, n: string) => replies(page).filter({ hasText: `New load ${n}` });
const option = (m: ReturnType<typeof lastReply>, name: string | RegExp) => m.getByTestId('assistant-chip').filter({ hasText: name });

/** A fresh truck and its usual driver, the smallest that fits `kg`, so the suggestion is known. */
async function fleet(request: APIRequestContext, kg: number) {
  const vijay = await asUser(request, USERS.carrier);
  const d = (await (await vijay.post('/carrier/drivers', { name: `Chat Driver ${uniq()}`, phone: `+9190${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, licenceNumber: `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`, licenceClass: 'HGV', licenceExpiry: day(700) })).json()).driver as { id: string; name: string };
  const t = (await (await vijay.post('/carrier/trucks', { number: `TN${10 + Math.floor(Math.random() * 89)}OC${1000 + Math.floor(Math.random() * 8999)}`, truckType: '32ft SXL', ownership: 'OWN', capacityKg: kg, usualDriverId: d.id, ...docs })).json()).truck as { id: string; number: string };
  await vijay.post('/notifications/read-all'); // start with nothing unread
  return { vijay, truck: t, driver: d };
}
const confirm = async (page: Page) => {
  const card = lastReply(page).getByTestId('assistant-action-card');
  await expect(card).toBeVisible();
  await card.getByTestId('assistant-action-confirm').click();
  await expect(card.getByTestId('assistant-action-result')).toBeVisible();
};
const loadPanel = async (c: Awaited<ReturnType<typeof asUser>>, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load.panel;

test.describe('Carrier: a new order reaches the chat', () => {
  test('badge, one short message with the free pair, Accept in one tap (no card) → assign step with the suggestion → Assign (no card) → shipper is told', async ({ page, request }) => {
    const { vijay, truck, driver } = await fleet(request, 5950);
    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    const anita = await shipperHead(request);
    await anita.post('/notifications/read-all');
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 5.9 });

    const badge = page.getByTestId('assistant-unread');
    await expect(badge).toHaveText('1', { timeout: 45_000 });
    await expect(page.getByTestId('assistant-open')).toHaveAttribute('aria-label', /1 unread message/);
    await page.screenshot({ path: `${SHOTS}/chat-button-badge-1440.png`, clip: { x: 1440 - 160, y: 900 - 160, width: 160, height: 160 } });
    await page.reload(); // a refresh keeps the count and does not say it twice
    await expect(badge).toHaveText('1', { timeout: 45_000 });

    await page.getByTestId('assistant-open').click();
    await expect(badge).toHaveCount(0);
    const msg = offerMsg(page, trip.number);
    await expect(msg).toHaveCount(1);
    await expect(msg).toContainText('→');
    await expect(msg).toContainText('Free:');
    const text = ((await msg.textContent()) ?? '').replace(/\s/g, '');
    expect(text).toContain(truck.number.replace(/\s/g, ''));
    expect(text).toContain(driver.name.split(' ')[0]);
    expect(text).not.toMatch(/budget|Hey|Just so you know/i);
    expect(((await msg.locator('div.flow-root').first().innerText()).match(/\n/g) ?? []).length).toBeLessThanOrEqual(3); // short: one line and the free pair
    await expect(option(msg, 'Accept')).toHaveCount(1);
    await expect(option(msg, 'Pass')).toHaveCount(0); // Pass lives in View
    await expect(option(msg, 'View')).toHaveCount(1);
    await page.screenshot({ path: `${SHOTS}/offer-message-1440.png` });

    // One tap accepts: no confirm card, the result and the next step in the same reply.
    await option(msg, 'Accept').click();
    await expect(lastReply(page)).toContainText(`Accepted ${trip.number}`, { timeout: 20_000 });
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    expect(await loadPanel(vijay, trip.id)).toBe('won');
    // The offer message is history now: Accept ticked, View not tappable, also after a refresh.
    const locked = async () => {
      await expect(option(offerMsg(page, trip.number), 'Accept')).toBeDisabled();
      await expect(option(offerMsg(page, trip.number), 'Accept')).toHaveAttribute('aria-pressed', 'true');
      await expect(option(offerMsg(page, trip.number), 'View')).toBeDisabled();
    };
    await locked();
    await expect(lastReply(page)).toContainText(`Assign truck for ${trip.number}`);
    await expect(lastReply(page)).toContainText(truck.number);
    await expect(lastReply(page)).toContainText('(suggested)');
    for (const b of ['Assign', 'Change', 'Later']) await expect(option(lastReply(page), new RegExp(`^${b}$`))).toHaveCount(1);

    // Assign assigns exactly that pair, no card; the shipper is told.
    await option(lastReply(page), /^Assign$/).click();
    await expect(lastReply(page)).toContainText(`Assigned ${truck.number}`, { timeout: 20_000 });
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await expect(option(replies(page).filter({ hasText: `Assign truck for ${trip.number}` }), /^Assign$/)).toBeDisabled();
    await page.reload();
    await expect(option(offerMsg(page, trip.number), 'Accept')).toBeDisabled();
    await expect(option(replies(page).filter({ hasText: `Assign truck for ${trip.number}` }), /^Change$/)).toBeDisabled();
    const detail = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(detail.panel).not.toBe('won');
    const told = (await (await anita.get('/notifications')).json()).notifications as { title: string }[];
    expect(told.some((n) => n.title.includes(trip.number))).toBe(true);
  });

  test('a stale Accept (offer already accepted elsewhere by us) says Already accepted and still shows a live assign step', async ({ page, request }) => {
    const { vijay, truck } = await fleet(request, 5350);
    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 5.3 });
    await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 45_000 });
    await page.getByTestId('assistant-open').click();
    await expect(offerMsg(page, trip.number)).toHaveCount(1);
    // Accepted from the shipment page meanwhile; the notice in the chat still shows Accept.
    expect((await vijay.post(`/carrier/loads/${trip.id}/accept`)).ok()).toBe(true);
    await option(offerMsg(page, trip.number), 'Accept').click();
    await expect(lastReply(page)).toContainText(`Already accepted ${trip.number}`, { timeout: 20_000 });
    await expect(lastReply(page)).toContainText(`Assign truck for ${trip.number}`);
    await expect(lastReply(page)).toContainText(truck.number);
    await expect(lastReply(page)).not.toContainText("Couldn't accept");
    // The earlier notice's tap (a user message) must not switch the assign step off.
    for (const b of ['Assign', 'Change', 'Later']) await expect(option(lastReply(page), new RegExp(`^${b}$`))).toBeEnabled();
    await option(lastReply(page), /^Assign$/).click();
    await expect(lastReply(page)).toContainText(`Assigned ${truck.number}`, { timeout: 20_000 });
  });

  test('Later leaves the load won; Change shows the free trucks and drivers and picking both assigns, no card', async ({ page, request }) => {
    retireTestFleets();
    const { vijay, truck, driver } = await fleet(request, 5850);
    const restore = onlyTheseTrucks([truck.id]); // the truck list shows only the first few
    try {
    await loginUi(page, USERS.carrier, '/carrier');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
      const anita = await shipperHead(request);
      const t1 = await bookPune(anita, await refs(anita), { weightTonnes: 5.8 });
      await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 45_000 });
      await page.getByTestId('assistant-open').click();
      await option(offerMsg(page, t1.number), 'Accept').click();
      await expect(lastReply(page)).toContainText(`Assign truck for ${t1.number}`, { timeout: 20_000 });
      await option(lastReply(page), /^Later$/).click();
      await expect(lastReply(page)).toContainText('OK');
      expect(await loadPanel(vijay, t1.id)).toBe('won');
      // The same step again from the shipment, then Change.
      const t2 = await bookPune(anita, await refs(anita), { weightTonnes: 5.8 });
      await expect(offerMsg(page, t2.number)).toHaveCount(1, { timeout: 60_000 });
      await option(offerMsg(page, t2.number), 'Accept').click();
      await expect(lastReply(page)).toContainText(`Assign truck for ${t2.number}`, { timeout: 20_000 });
      await option(lastReply(page), /^Change$/).click();
      await expect(lastReply(page)).toContainText(/Which truck/);
      // The first card with this truck is the one-tap "Suggested" pair, which assigns at once; the truck's own card asks for the driver.
      await (await offered(page, new RegExp(truck.number))).filter({ hasNotText: 'Suggested' }).first().click();
      await expect(lastReply(page)).toContainText(/Who should drive/);
      await lastReply(page).getByTestId('assistant-chip').filter({ hasText: driver.name }).first().click();
      await expect(lastReply(page)).toContainText(`Assigned ${truck.number}`, { timeout: 20_000 });
      await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
      expect(await loadPanel(vijay, t2.id)).not.toBe('won');
    } finally {
      restore();
    }
  });

  test('Assign → Issue LR → e-way bill typed (12 digits only) → Issue LR card → LR number shown', async ({ page, request }) => {
    const { vijay, truck } = await fleet(request, 5450);
    const eway = `${Date.now()}`.slice(-12); // a bill number is one record: never reuse another test's
    const spaced = eway.replace(/(\d{4})(?=\d)/g, '$1 ');
    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 5.4 });
    await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 45_000 });
    await page.getByTestId('assistant-open').click();
    await option(offerMsg(page, trip.number), 'Accept').click();
    await expect(lastReply(page)).toContainText(`Assign truck for ${trip.number}`, { timeout: 20_000 });
    await option(lastReply(page), /^Assign$/).click();
    await expect(lastReply(page)).toContainText(`Assigned ${truck.number}`, { timeout: 20_000 });
    await option(lastReply(page), 'Issue LR').click();
    await expect(lastReply(page)).toContainText(/E-way bill no\./);
    await expect(option(lastReply(page), 'No e-way bill')).toHaveCount(1);
    await page.getByTestId('assistant-input').fill('12345');
    await page.getByTestId('assistant-input').press('Enter');
    await expect(lastReply(page)).toContainText('12 digits');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await page.getByTestId('assistant-input').fill(spaced);
    await page.getByTestId('assistant-input').press('Enter');
    await expect(lastReply(page).getByTestId('assistant-action-card')).toContainText(spaced);
    await confirm(page);
    await expect(lastReply(page).getByTestId('assistant-action-result')).toContainText(/LR|KRL/i);
    const d = (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
    expect(d.execution.lr?.number).toBeTruthy();
    expect(d.execution.lr?.ewayBills.map((e: { number: string }) => e.number)).toEqual([eway]);
  });

  test('Pass still asks to confirm; View shows the shipment', async ({ page, request }) => {
    const { vijay } = await fleet(request, 5750);
    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 5.7 });
    await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 45_000 });
    await page.getByTestId('assistant-open').click();
    const msg = offerMsg(page, trip.number);
    await expect(msg).toHaveCount(1);
    await option(msg, 'View').click();
    await option(lastReply(page), 'Pass').click();
    await expect(lastReply(page)).toContainText(/why|reason/i);
    expect(await loadPanel(vijay, trip.id)).toBe('offer');
    await page.getByTestId('assistant-menu').click();
  });

  test('a request with no fixed rate says Quote request and offers Send rate instead of Accept', async ({ page, request }) => {
    await fleet(request, 5650);
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar] });
    try {
      await loginUi(page, USERS.carrier, '/carrier');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
      const trip = (await (await lane.book('BROADCAST', { quoteWindowHours: 4 })).json()).trip;
      await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 45_000 });
      await page.getByTestId('assistant-open').click();
      const msg = replies(page).filter({ hasText: `Quote request ${trip.number}` });
      await expect(msg).toHaveCount(1);
      await expect(option(msg, 'Accept')).toHaveCount(0);
      await expect(msg.getByText('Send rate').first()).toBeVisible();
    } finally {
      await lane.restore();
    }
  });

  test('accounts sees the order but no Accept, Pass or Assign', async ({ page, request }) => {
    await fleet(request, 5550);
    const suresh = await asUser(request, USERS.carrierAccounts);
    await suresh.post('/notifications/read-all');
    await loginUi(page, USERS.carrierAccounts, '/carrier');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 5.6 });
    await expect(page.getByTestId('assistant-unread')).toHaveText('1', { timeout: 45_000 });
    await page.getByTestId('assistant-open').click();
    const msg = offerMsg(page, trip.number);
    await expect(msg).toHaveCount(1);
    await expect(option(msg, /Accept|Pass|Assign/)).toHaveCount(0);
    await expect(option(msg, 'View')).toHaveCount(1);
  });

  test('the pop-up sits at the top right on a desktop and full width under the header on a phone, clear of the bell and the chat button', async ({ page, request }) => {
    await fleet(request, 5550);
    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 5.5 });
    const toast = page.getByTestId('toast').filter({ hasText: trip.number });
    await expect(toast).toBeVisible({ timeout: 45_000 });
    await toast.hover(); // hovering pauses the auto-hide
    let b = (await toast.boundingBox())!;
    const bell = (await page.getByTestId('notif-bell').boundingBox())!;
    expect(b.y).toBeLessThan(160);
    expect(b.y).toBeGreaterThanOrEqual(bell.y + bell.height);
    expect(b.x + b.width).toBeGreaterThan(1440 - 40);
    await page.screenshot({ path: `${SHOTS}/toast-top-right-1440.png` });
    // With the chat open, the pop-up stays above the chat window.
    await page.getByTestId('assistant-open').click();
    const panel = (await page.getByTestId('assistant-panel').boundingBox())!;
    if (await toast.isVisible()) {
      b = (await toast.boundingBox())!;
      expect(b.y + b.height).toBeLessThan(panel.y);
    }
    await page.getByTestId('assistant-panel').getByRole('button', { name: /close/i }).first().click().catch(() => undefined);

    // Phone width: a second order, shown under the header, inside the screen.
    await page.setViewportSize({ width: 390, height: 844 });
    const second = await bookPune(anita, await refs(anita), { weightTonnes: 5.5 });
    const t2 = page.getByTestId('toast').filter({ hasText: second.number });
    await expect(t2).toBeVisible({ timeout: 45_000 });
    await t2.hover();
    b = (await t2.boundingBox())!;
    const bellPhone = (await page.getByTestId('notif-bell').boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    expect(b.y).toBeGreaterThanOrEqual(bellPhone.y + bellPhone.height);
    const fab = await page.getByTestId('assistant-open').boundingBox();
    if (fab) expect(b.y + b.height).toBeLessThan(fab.y);
    await page.screenshot({ path: `${SHOTS}/toast-top-390.png` });
    // Close with ×.
    await t2.getByTestId('toast-close').click();
    await expect(t2).toHaveCount(0);
  });
});
