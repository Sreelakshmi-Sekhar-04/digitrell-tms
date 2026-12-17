import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, refs } from './trips.helpers';

/**
 * The click-first assistant (shipper): a main menu of options, guided steps over real data, grouped booking
 * questions and page links. Run against the fake model (ASSISTANT_FAKE_MODEL=1) for the parts that reach the AI.
 */
const panel = (page: Page) => page.getByTestId('assistant-panel');
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const userBubbles = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
const option = (page: Page, name: string | RegExp) => lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: name });
const record = (page: Page, name: string | RegExp) => lastReply(page).getByTestId('assistant-guide-record').filter({ hasText: name });
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

async function openAssistant(page: Page) {
  await loginUi(page, USERS.demoHead);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
}

async function menu(page: Page, label: string) {
  await page.getByTestId('assistant-starter').filter({ hasText: label }).click();
  await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
}

async function pickOption(page: Page, name: string | RegExp) {
  await option(page, name).first().click();
  await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
}

test.describe('Guided assistant: chat interactions', () => {
  test('opens on a greeting and the main options; a choice continues without typing', async ({ page }) => {
    await openAssistant(page);
    await expect(page.getByTestId('assistant-empty')).toContainText('Hi Lakshmi! What would you like to do today?');
    const starters = page.getByTestId('assistant-starter');
    await expect(starters).toHaveText([
      'Book a shipment',
      'Track a shipment',
      'View shipments',
      'Find a carrier',
      'Manage bookings',
      'View exceptions',
      'Other',
    ]);
    await shot(page, '01-welcome-menu');

    await menu(page, 'View shipments');
    await expect(userBubbles(page).last()).toHaveText(/View shipments/);
    await expect(lastReply(page)).toContainText('Which shipments would you like to see?');
    // Each shipments tab is offered with its live count.
    for (const tab of ['All', 'Needs action', 'In transit', 'Delivered and billed', 'Closed'])
      await expect(option(page, tab)).toHaveCount(1);
    await expect(page.getByTestId('assistant-input')).toHaveValue('');
    await shot(page, '02-view-shipments-options');
  });

  test('several steps by clicks, an earlier choice changed, and values kept in the conversation', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const closed = (await (await api.get('/trips?tab=closed&days=0')).json()) as { trips: { number: string }[] };
    const transit = (await (await api.get('/trips?tab=transit&days=0')).json()) as { trips: { id: string; number: string }[] };
    await openAssistant(page);
    await menu(page, 'View shipments');
    const tabsReply = replies(page).nth(0);
    await pickOption(page, 'In transit');
    await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toContainText(transit.trips[0].number);
    await record(page, transit.trips[0].number).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(transit.trips[0].number);

    // Change the earlier choice: the tabs message is still there and still clickable.
    await tabsReply.getByTestId('assistant-guide-option').filter({ hasText: 'Closed' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toContainText(closed.trips[0].number);
    // Everything chosen so far stays in the chat.
    await expect(userBubbles(page)).toHaveText([/View shipments/, /In transit/, new RegExp(transit.trips[0].number), /Closed/]);
    await shot(page, '03-changed-earlier-choice');

    // Back and Main menu chips.
    await lastReply(page).getByTestId('assistant-guide-nav').filter({ hasText: 'Main menu' }).click();
    await expect(lastReply(page)).toContainText('What would you like to do next?');
    await expect(lastReply(page).getByTestId('assistant-guide-option')).toHaveCount(7);
  });

  test('a typed custom answer: a shipment number answers the open search; unknown text offers the AI', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const all = (await (await api.get('/trips?days=0')).json()) as { trips: { id: string; number: string; status: string }[] };
    const target = all.trips[3];
    await openAssistant(page);
    await menu(page, 'Track a shipment');
    await expect(lastReply(page)).toContainText(/on the road|No shipments are on the road/);
    await expect(lastReply(page).getByTestId('assistant-guide-search')).toBeVisible();

    await page.getByTestId('assistant-input').fill(target.number);
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    const detail = lastReply(page).getByTestId('assistant-guide-detail');
    await expect(detail).toContainText(target.number);
    await expect(lastReply(page).getByTestId('assistant-guide-link').filter({ hasText: 'Open shipment details' })).toBeVisible();
    await shot(page, '04-track-typed-number');

    await lastReply(page).getByTestId('assistant-guide-nav').filter({ hasText: 'Track a shipment' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await page.getByTestId('assistant-input').fill('zzz-no-such-thing');
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toContainText('No shipment matches “zzz-no-such-thing”');
    // The AI is one tap away for anything the search does not cover.
    await option(page, 'Ask the assistant instead').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(userBubbles(page).last()).toHaveText(/zzz-no-such-thing/);
  });

  test('Other offers the AI questions; a tapped question is answered by the AI', async ({ page }) => {
    await openAssistant(page);
    await menu(page, 'Other');
    await expect(page.getByTestId('assistant-input')).toBeFocused();
    await pickOption(page, "What's waiting for my approval?");
    await expect(lastReply(page)).toContainText(/approvals? waiting for you|Nothing is waiting for your approval/);
  });

});

test.describe('Guided assistant: loading and failures', () => {
  // The error case answers 503 on purpose.
  test.use({ allowedConsole: /status of 503/ });

  test('loading, error with Retry, and empty states', async ({ page }) => {
    await openAssistant(page);
    // Loading: the reply says what it is looking up.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/trips?*tab=transit*', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByTestId('assistant-starter').filter({ hasText: 'Track a shipment' }).click();
    await expect(lastReply(page).getByTestId('assistant-status')).toHaveText(/Looking up your shipments/);
    await shot(page, '05-loading');
    release();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await page.unroute('**/api/trips?*tab=transit*');

    // Error, then Retry once the service is back.
    await page.route('**/api/carriers', (route) => route.fulfill({ status: 503, body: '{"error":{"code":"DOWN","message":"down"}}' }));
    // The header has no Main menu button any more: typing "menu" shows the menu.
    await page.getByTestId('assistant-input').fill('menu');
    await page.getByTestId('assistant-input').press('Enter');
    await pickOption(page, 'Find a carrier');
    await option(page, 'Browse carriers').click();
    await expect(lastReply(page).getByTestId('assistant-error')).toContainText('could not be loaded');
    await shot(page, '06-error-retry');
    await page.unroute('**/api/carriers');
    await lastReply(page).getByTestId('assistant-retry').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toBeVisible();

    // Empty: no shipments in a group.
    await page.route('**/api/trips?*tab=waiting*', (route) =>
      route.fulfill({ json: { trips: [], page: 1, pageSize: 20, total: 0, counts: { all: 0, action: 0, transit: 0, delivered: 0, closed: 0 } } }),
    );
    // The header has no Main menu button any more: typing "menu" shows the menu.
    await page.getByTestId('assistant-input').fill('menu');
    await page.getByTestId('assistant-input').press('Enter');
    await pickOption(page, 'Manage bookings');
    await pickOption(page, 'Finding a carrier');
    await expect(lastReply(page)).toContainText('No shipments in finding a carrier right now.');
    await expect(option(page, 'Book a shipment')).toBeVisible();
  });
});

test.describe('Guided assistant: an API without the guided booking routes', () => {
  // An API started before this feature (not restarted or redeployed) answers 404 "No such API route.".
  test.use({ allowedConsole: /status of 404|guide\/booking-form is missing/ });

  test('Book a shipment falls back to the assistant and the page instead of an error', async ({ page }) => {
    await page.route('**/api/assistant/guide/**', (route) =>
      route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'No such API route.' } } }),
    );
    await openAssistant(page);
    await menu(page, 'Book a shipment');
    await expect(lastReply(page).getByTestId('assistant-error')).toHaveCount(0);
    await expect(lastReply(page)).toContainText('The quick booking form is not available on this server yet');
    await expect(lastReply(page).getByTestId('assistant-guide-link').filter({ hasText: 'Open the Book a shipment page' })).toBeVisible();
    await shot(page, '25-book-fallback');
    // The AI's own booking form still works.
    await option(page, 'Book with the assistant').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-form')).toBeVisible();
  });
});

test.describe('Guided assistant: application data and navigation', () => {
  test('tracking lists the real shipments on the road and opens the right shipment page', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const transit = (await (await api.get('/trips?tab=transit&days=0')).json()) as { trips: { id: string; number: string }[]; total: number };
    expect(transit.trips.length).toBeGreaterThan(0);
    await openAssistant(page);
    await menu(page, 'Track a shipment');
    const shown = await lastReply(page).getByTestId('assistant-guide-record').count();
    expect(shown).toBe(Math.min(6, transit.trips.length));
    for (let i = 0; i < shown; i++)
      await expect(lastReply(page).getByTestId('assistant-guide-record').nth(i)).toContainText(transit.trips[i].number);

    const target = transit.trips[0];
    await record(page, target.number).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await shot(page, '07-track-detail');
    await lastReply(page).getByTestId('assistant-guide-link').filter({ hasText: 'Open shipment details' }).click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${target.id}$`));
    await expect(panel(page)).toBeHidden();
    await expect(page.getByText(target.number).first()).toBeVisible();
  });

  test('exceptions: a category lists the same shipments as the Shipments view and links to it', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const ex = (await (await api.get('/trips?view=exceptions&days=0')).json()) as { trips: { number: string }[]; total: number };
    await openAssistant(page);
    await menu(page, 'View exceptions');
    for (const c of ['Shipment exceptions', 'Delayed', 'At risk', 'Needs action', 'PODs to review']) await expect(option(page, c)).toHaveCount(1);
    await pickOption(page, 'Shipment exceptions');
    if (ex.total === 0) await expect(lastReply(page)).toContainText('No shipments in shipment exceptions');
    else {
      await expect(lastReply(page).getByTestId('assistant-guide-record')).toHaveCount(Math.min(6, ex.trips.length));
      await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toContainText(ex.trips[0].number);
      await shot(page, '08-exceptions');
      await lastReply(page).getByTestId('assistant-guide-link').click();
      await expect(page).toHaveURL(/\/shipments\?view=exceptions$/);
      await expect(page.getByText('Showing: Shipment exceptions')).toBeVisible();
    }
  });

  test('manage bookings lists the shipments still finding a carrier', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const waiting = (await (await api.get('/trips?tab=waiting&days=0')).json()) as { trips: { number: string; status: string }[]; total: number };
    expect(waiting.trips.every((t) => ['REQUEST_RECEIVED', 'BOOKED', 'QUOTES_REQUESTED'].includes(t.status))).toBe(true);
    await openAssistant(page);
    await menu(page, 'Manage bookings');
    await expect(option(page, 'Finding a carrier')).toContainText(String(waiting.total));
    await pickOption(page, 'Finding a carrier');
    if (waiting.total) await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toContainText(waiting.trips[0].number);
    await shot(page, '09-manage-bookings');
  });

  test('find a carrier: browse, search and open a carrier from the real master data', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const { carriers } = (await (await api.get('/carriers')).json()) as { carriers: { name: string; isActive: boolean }[] };
    const first = carriers.find((c) => c.isActive)!;
    await openAssistant(page);
    await menu(page, 'Find a carrier');
    await pickOption(page, 'Browse carriers');
    await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toContainText(first.name);
    // Typed text answers the carrier search.
    const word = first.name.split(' ')[0];
    await page.getByTestId('assistant-input').fill(word);
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await record(page, first.name).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(first.name);
    await shot(page, '10-carrier-detail');
    await lastReply(page).getByTestId('assistant-guide-link').click();
    await expect(page).toHaveURL(/\/masters\?tab=carriers$/);

    // By route: the lanes and their carriers.
    await page.getByTestId('assistant-open').click();
    // The header has no Main menu button any more: typing "menu" shows the menu.
    await page.getByTestId('assistant-input').fill('menu');
    await page.getByTestId('assistant-input').press('Enter');
    await pickOption(page, 'Find a carrier');
    await pickOption(page, 'By route');
    await expect(lastReply(page).getByTestId('assistant-guide-record').first()).toBeVisible();
    await lastReply(page).getByTestId('assistant-guide-record').first().click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page)).toContainText(/carrier/);
  });

  test("another company's shipment is never shown", async ({ page, request }) => {
    // A shipment of another shipper (Sunrise Foods), booked for this test.
    const anita = await asUser(request, USERS.shipperHead);
    const theirs = (await book(anita, await refs(anita), { sourcingMode: 'BROADCAST' })).number;
    await openAssistant(page);
    await menu(page, 'Track a shipment');
    await page.getByTestId('assistant-input').fill(theirs);
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toContainText(`No shipment matches “${theirs}”`);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toHaveCount(0);
  });

  test('the carrier assistant has its own guided menu, never the shipper options', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByTestId('assistant-open').click();
    // Carrier options (see carrier-assistant.guided.ui.spec.ts); none of the shipper's.
    await expect(page.getByTestId('assistant-starter').first()).toContainText('Quote requests');
    await expect(page.getByTestId('assistant-starter').filter({ hasText: /Book a shipment|Find a carrier/ })).toHaveCount(0);
  });
});
