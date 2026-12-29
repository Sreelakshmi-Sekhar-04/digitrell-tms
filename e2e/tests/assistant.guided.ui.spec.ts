import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { expand, choice, lastReply, replies, settled, tapChoice, CHOICE, LINK, choices, quietNotices, turn } from './assistant.chat.helpers';
import { book, refs } from './trips.helpers';

/**
 * The click-first assistant (shipper): a main menu of options, guided steps over real data, grouped booking
 * questions and page links. Run against the fake model (ASSISTANT_FAKE_MODEL=1) for the parts that reach the AI.
 */
const panel = (page: Page) => page.getByTestId('assistant-panel');
const userBubbles = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
const option = choice;
const record = choice;
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

async function openAssistant(page: Page) {
  await loginUi(page, USERS.demoHead);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
}

async function menu(page: Page, label: string) {
  await tapChoice(page, label);
}

async function pickOption(page: Page, name: string | RegExp) {
  await tapChoice(page, name);
}

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Guided assistant: chat interactions', () => {
  test('opens on a greeting and the main options; a choice continues without typing', async ({ page }) => {
    await openAssistant(page);
    await expect(page.getByTestId('assistant-empty')).toContainText(/Good (morning|afternoon|evening), Lakshmi! 👋 Welcome back\. What can I help you with today\?/);
    // Two choices are shown; the rest are behind More options.
    await expect(page.getByTestId('assistant-chip')).toHaveText(['Book a shipment', 'Track a shipment']);
    await expand(page);
    await expect(choices(page)).toHaveText([
      'Book a shipment',
      'Track a shipment',
      'View shipments',
      'Find a carrier',
      'Manage bookings',
      'View exceptions',
      'Ask something else',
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
    await pickOption(page, 'In transit');
    await expect(choices(page).first()).toContainText(transit.trips[0].number);
    await record(page, transit.trips[0].number).click();
    await settled(page);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(transit.trips[0].number);

    // Choices the chat has moved past are history (greyed); the course is changed from the main menu.
    await expect(page.locator(CHOICE).filter({ hasText: 'Closed' }).first()).toBeDisabled();
    await pickOption(page, 'Main menu');
    await expect(lastReply(page)).toContainText('What would you like to do next?');
    await expect(choices(page)).toHaveCount(7);
    await pickOption(page, 'View shipments');
    await pickOption(page, 'Closed');
    await expect(choices(page).first()).toContainText(closed.trips[0].number);
    // Everything chosen so far stays in the chat.
    await expect(userBubbles(page)).toHaveText([/View shipments/, /In transit/, new RegExp(transit.trips[0].number), /Main menu/, /View shipments/, /Closed/]);
    await shot(page, '03-changed-earlier-choice');
  });

  test('a typed custom answer: a shipment number answers the open search; unknown text offers the AI', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const all = (await (await api.get('/trips?days=0')).json()) as { trips: { id: string; number: string; status: string }[] };
    const target = all.trips[3];
    await openAssistant(page);
    await menu(page, 'Track a shipment');
    await expect(lastReply(page)).toContainText(/on the road|No shipments are on the road/);

    await page.getByTestId('assistant-input').fill(target.number);
    await page.getByTestId('assistant-send').click();
    await settled(page);
    const detail = lastReply(page).getByTestId('assistant-guide-detail');
    await expect(detail).toContainText(target.number);
    await expect(turn(page).locator(LINK).filter({ hasText: 'Open shipment details' })).toBeVisible();
    await shot(page, '04-track-typed-number');

    await choices(page).filter({ hasText: 'Track a shipment' }).click();
    await settled(page);
    // An open search takes the typed words: ask for Track again, and type straight under it.
    await page.getByTestId('assistant-menu').click();
    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).last().click();
    await expect(lastReply(page)).toContainText(/on the road/);
    await page.getByTestId('assistant-input').fill('zzz-no-such-thing');
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toContainText('I couldn\'t find a shipment for “zzz-no-such-thing”');
    // The AI is one tap away for anything the search does not cover.
    await option(page, 'Ask the assistant instead').click();
    await settled(page);
    await expect(userBubbles(page).last()).toHaveText(/zzz-no-such-thing/);
  });

  test('Other offers the AI questions; a tapped question is answered by the AI', async ({ page }) => {
    await openAssistant(page);
    await settled(page);
    await choice(page, 'Ask something else').click();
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
    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).click();
    await expect(lastReply(page).getByTestId('assistant-typing')).toContainText('Looking up your shipments');
    await shot(page, '05-loading');
    release();
    await settled(page);
    await page.unroute('**/api/trips?*tab=transit*');

    // Error, then Retry once the service is back.
    await page.route('**/api/carriers', (route) => route.fulfill({ status: 503, body: '{"error":{"code":"DOWN","message":"down"}}' }));
    await page.getByTestId('assistant-menu').click();
    await pickOption(page, 'Find a carrier');
    await option(page, 'Browse carriers').click();
    await expect(lastReply(page).getByTestId('assistant-error')).toContainText('I couldn\'t load that just now.');
    await shot(page, '06-error-retry');
    await page.unroute('**/api/carriers');
    await lastReply(page).getByTestId('assistant-retry').click();
    await settled(page);
    await expect(choices(page).first()).toBeVisible();

    // Empty: no shipments in a group.
    await page.route('**/api/trips?*tab=waiting*', (route) =>
      route.fulfill({ json: { trips: [], page: 1, pageSize: 20, total: 0, counts: { all: 0, action: 0, transit: 0, delivered: 0, closed: 0 } } }),
    );
    await page.getByTestId('assistant-menu').click();
    await pickOption(page, 'Manage bookings');
    await pickOption(page, 'Finding a carrier');
    await expect(lastReply(page)).toContainText('You have no shipments in finding a carrier right now.');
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
    await expect(lastReply(page)).toContainText('Quick booking isn\'t available on this server yet');
    await expect(turn(page).locator(LINK).filter({ hasText: 'Use the booking page' })).toBeVisible();
    await shot(page, '25-book-fallback');
    // The AI's own booking form still works.
    await option(page, 'Book with the assistant').click();
    await settled(page);
    // It asks its questions one at a time in the chat.
    await expect(lastReply(page)).toContainText(/pick ?up/i);
  });
});

test.describe('Guided assistant: application data and navigation', () => {
  test('tracking lists the real shipments on the road and opens the right shipment page', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const transit = (await (await api.get('/trips?tab=transit&days=0')).json()) as { trips: { id: string; number: string }[]; total: number };
    expect(transit.trips.length).toBeGreaterThan(0);
    await openAssistant(page);
    await menu(page, 'Track a shipment');
    const shown = await choice(page, /SH-\d+/).count();
    expect(shown).toBe(Math.min(6, transit.trips.length));
    for (let i = 0; i < shown; i++)
      await expect(choices(page).nth(i)).toContainText(transit.trips[i].number);

    const target = transit.trips[0];
    await record(page, target.number).click();
    await settled(page);
    await shot(page, '07-track-detail');
    await turn(page).locator(LINK).filter({ hasText: 'Open shipment details' }).click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${target.id}$`));
    await expect(panel(page)).toBeVisible(); // on a desktop the window floats and stays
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
      await expect(choice(page, /SH-\d+/)).toHaveCount(Math.min(6, ex.trips.length));
      await expect(choices(page).first()).toContainText(ex.trips[0].number);
      await shot(page, '08-exceptions');
      await turn(page).locator(LINK).click();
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
    if (waiting.total) await expect(choices(page).first()).toContainText(waiting.trips[0].number);
    await shot(page, '09-manage-bookings');
  });

  test('find a carrier: browse, search and open a carrier from the real master data', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const { carriers } = (await (await api.get('/carriers')).json()) as { carriers: { name: string; isActive: boolean }[] };
    const first = carriers.find((c) => c.isActive)!;
    await openAssistant(page);
    await menu(page, 'Find a carrier');
    await settled(page);
    await choice(page, 'Browse carriers').click();
    await expect(choices(page).first()).toContainText(first.name);
    // Typed text, straight under the list (also with More options open), answers the carrier search.
    await settled(page);
    const word = first.name.split(' ')[0];
    await page.getByTestId('assistant-input').fill(word);
    await page.getByTestId('assistant-send').click();
    await settled(page);
    await record(page, first.name).click();
    await settled(page);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(first.name);
    await shot(page, '10-carrier-detail');
    await turn(page).locator(LINK).click();
    await expect(page).toHaveURL(/\/masters\?tab=carriers$/);

    // By route: the lanes and their carriers.
    await expect(panel(page)).toBeVisible(); // still open on a desktop
    await page.getByTestId('assistant-menu').click();
    await pickOption(page, 'Find a carrier');
    await pickOption(page, 'By route');
    await expect(choices(page).first()).toBeVisible();
    await choices(page).first().click();
    await settled(page);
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
    await expect(lastReply(page)).toContainText(`I couldn\'t find a shipment for “${theirs}”`);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toHaveCount(0);
  });

  test('the carrier assistant has its own guided menu, never the shipper options', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByTestId('assistant-open').click();
    // Carrier options (see carrier-assistant.guided.ui.spec.ts); none of the shipper's.
    await expect(page.getByTestId('assistant-chip').first()).toContainText('Available shipments');
    await expand(page);
    await expect(choice(page, /Book a shipment|Find a carrier/)).toHaveCount(0);
  });
});
