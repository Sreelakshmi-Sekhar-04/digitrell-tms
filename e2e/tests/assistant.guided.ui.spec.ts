import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, refs } from './trips.helpers';
import { choices, current, lastReply, panel, pick, replies, shot, typeMenu, userBubbles } from './assistant.menu.helpers';

/**
 * The click-first assistant (shipper): a menu of choices (two shown, the rest under More options), guided steps over
 * real data, and page links. Run against the fake model (ASSISTANT_FAKE_MODEL=1) for the parts that reach the AI.
 */
const MENU = ['Book a shipment', 'Track a shipment', 'View shipments', 'Find a carrier', 'Manage bookings', 'View exceptions', 'Ask something else'];
const isNav = (c: string) => c === 'Main menu' || c.startsWith('← ');

async function openAssistant(page: Page) {
  await loginUi(page, USERS.demoHead);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
  await expect(replies(page).first()).toContainText('What can I help you with today?');
}

/** A choice of the opening menu (the first reply, so later replies never get in the way). */
const menu = (page: Page, label: string) => pick(page, label, replies(page).first());

/** The records of a reply (its choices without the navigation and page links). */
const records = async (page: Page) => (await choices(page, await current(page))).filter((c) => !isNav(c) && !c.startsWith('Open '));

test.describe('Guided assistant: chat interactions', () => {
  test('opens on a greeting and the main choices; a choice continues without typing', async ({ page }) => {
    await openAssistant(page);
    await expect(page.getByTestId('assistant-empty')).toContainText('Hi Lakshmi');
    // Two choices show; the rest of the menu is under More options.
    await expect(replies(page).first().getByTestId('assistant-chip')).toHaveCount(2);
    expect(await choices(page, replies(page).first())).toEqual(MENU);
    await shot(page, '01-welcome-menu');

    await menu(page, 'View shipments');
    await expect(userBubbles(page).last()).toHaveText(/View shipments/);
    await expect(lastReply(page)).toContainText('Which shipments would you like to see?');
    // Each shipments tab is offered.
    const tabs = await choices(page, await current(page));
    for (const tab of ['All', 'Needs action', 'In transit', 'Delivered and billed', 'Closed']) expect(tabs).toContain(tab);
    await expect(page.getByTestId('assistant-input')).toHaveValue('');
    await shot(page, '02-view-shipments-options');
  });

  test('several steps by clicks, an earlier choice changed, and values kept in the conversation', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const closed = (await (await api.get('/trips?tab=closed&days=0')).json()) as { trips: { number: string }[] };
    const transit = (await (await api.get('/trips?tab=transit&days=0')).json()) as { trips: { id: string; number: string }[] };
    await openAssistant(page);
    await menu(page, 'View shipments');
    const tabsReply = await current(page);
    await pick(page, 'In transit');
    expect((await records(page))[0]).toContain(transit.trips[0].number);
    await pick(page, transit.trips[0].number);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(transit.trips[0].number);

    // Change the earlier choice: the tabs message is still there and still clickable.
    await pick(page, 'Closed', tabsReply);
    expect((await records(page))[0]).toContain(closed.trips[0].number);
    // Everything chosen so far stays in the chat.
    await expect(userBubbles(page)).toHaveText([/View shipments/, /In transit/, new RegExp(transit.trips[0].number), /Closed/]);
    await shot(page, '03-changed-earlier-choice');

    // The Main menu choice goes back to the start.
    await pick(page, 'Main menu');
    await expect(lastReply(page)).toContainText('What would you like to do next?');
    expect(await choices(page, await current(page))).toHaveLength(MENU.length);
  });

  test('a typed custom answer: a shipment number answers the open search; unknown text offers the AI', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const all = (await (await api.get('/trips?days=0')).json()) as { trips: { id: string; number: string; status: string }[] };
    const target = all.trips[3];
    await openAssistant(page);
    await menu(page, 'Track a shipment');
    await expect(lastReply(page)).toContainText(/on the road|Nothing is on the road/);

    await page.getByTestId('assistant-input').fill(target.number);
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(target.number);
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'Open shipment details' })).toBeVisible();
    await shot(page, '04-track-typed-number');

    await pick(page, 'Track a shipment');
    await page.getByTestId('assistant-input').fill('zzz-no-such-thing');
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toContainText("I couldn't find a shipment for “zzz-no-such-thing”");
    // The AI is one tap away for anything the search does not cover.
    await pick(page, 'Ask the assistant instead');
    await expect(userBubbles(page).last()).toHaveText(/zzz-no-such-thing/);
  });

  test('Ask something else offers the AI questions; a tapped question is answered by the AI', async ({ page }) => {
    await openAssistant(page);
    await menu(page, 'Ask something else');
    await expect(page.getByTestId('assistant-input')).toBeFocused();
    await pick(page, "What's waiting for my approval?");
    await expect(lastReply(page)).toContainText(/approvals? waiting for you|Nothing is waiting for your approval/);
  });
});

test.describe('Guided assistant: loading and failures', () => {
  // The error case answers 503 on purpose.
  test.use({ allowedConsole: /status of 503/ });

  test('loading, error with Try again, and empty states', async ({ page }) => {
    await openAssistant(page);
    // Loading: the reply says what it is looking up.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route('**/api/trips?*tab=transit*', async (route) => {
      await held;
      await route.continue();
    });
    await page.getByTestId('assistant-chip').filter({ hasText: 'Track a shipment' }).click();
    await expect(page.getByTestId('assistant-panel')).toContainText(/Looking up your shipments/);
    await shot(page, '05-loading');
    release();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await page.unroute('**/api/trips?*tab=transit*');

    // Error, then Try again once the service is back.
    await page.route('**/api/carriers', (route) => route.fulfill({ status: 503, body: '{"error":{"code":"DOWN","message":"down"}}' }));
    await typeMenu(page);
    await pick(page, 'Find a carrier');
    await pick(page, 'Browse carriers', undefined, false);
    await expect(lastReply(page).getByTestId('assistant-error')).toContainText("I couldn't load that just now.");
    await shot(page, '06-error-retry');
    await page.unroute('**/api/carriers');
    await lastReply(page).getByTestId('assistant-retry').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    expect((await records(page)).length).toBeGreaterThan(0);

    // Empty: no shipments in a group.
    await page.route('**/api/trips?*tab=waiting*', (route) =>
      route.fulfill({ json: { trips: [], page: 1, pageSize: 20, total: 0, counts: { all: 0, action: 0, transit: 0, delivered: 0, closed: 0 } } }),
    );
    await typeMenu(page);
    await pick(page, 'Manage bookings');
    await pick(page, 'Finding a carrier');
    await expect(lastReply(page)).toContainText('You have no shipments in finding a carrier right now.');
    expect(await choices(page, await current(page))).toContain('Book a shipment');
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
    await expect(lastReply(page)).toContainText("Quick booking isn't available on this server yet");
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'Use the booking page' })).toBeVisible();
    await shot(page, '25-book-fallback');
    // The AI's own booking questions still work.
    await pick(page, 'Book with the assistant');
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
  });
});

test.describe('Guided assistant: application data and navigation', () => {
  test('tracking lists the real shipments on the road and opens the right shipment page', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const transit = (await (await api.get('/trips?tab=transit&days=0')).json()) as { trips: { id: string; number: string }[]; total: number };
    expect(transit.trips.length).toBeGreaterThan(0);
    await openAssistant(page);
    await menu(page, 'Track a shipment');
    const shown = await records(page);
    expect(shown).toHaveLength(Math.min(6, transit.trips.length));
    for (let i = 0; i < shown.length; i++) expect(shown[i]).toContain(transit.trips[i].number);

    const target = transit.trips[0];
    await pick(page, target.number);
    await shot(page, '07-track-detail');
    await pick(page, 'Open shipment details', undefined, false);
    await expect(page).toHaveURL(new RegExp(`/shipments/${target.id}$`));
    // On a desktop the window floats and stays open (only a phone closes it).
    await expect(panel(page)).toBeVisible();
    await expect(page.getByText(target.number).first()).toBeVisible();
  });

  test('exceptions: a category lists the same shipments as the Shipments view and links to it', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const ex = (await (await api.get('/trips?view=exceptions&days=0')).json()) as { trips: { number: string }[]; total: number };
    await openAssistant(page);
    await menu(page, 'View exceptions');
    const cats = await choices(page, await current(page));
    for (const c of ['Shipment exceptions', 'Delayed', 'At risk', 'Needs action', 'PODs to review']) expect(cats).toContain(c);
    await pick(page, 'Shipment exceptions');
    if (ex.total === 0) await expect(lastReply(page)).toContainText('no shipments in shipment exceptions');
    else {
      const shown = await records(page);
      expect(shown).toHaveLength(Math.min(6, ex.trips.length));
      expect(shown[0]).toContain(ex.trips[0].number);
      await shot(page, '08-exceptions');
      await pick(page, /^Open .* in Shipments/, undefined, false);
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
    await expect(lastReply(page).locator('[data-testid="assistant-chip"], [data-testid="assistant-list-option"]').filter({ hasText: 'Finding a carrier' }).first()).toContainText(String(waiting.total));
    await pick(page, 'Finding a carrier');
    if (waiting.total) expect((await records(page))[0]).toContain(waiting.trips[0].number);
    await shot(page, '09-manage-bookings');
  });

  test('find a carrier: browse, search and open a carrier from the real master data', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const { carriers } = (await (await api.get('/carriers')).json()) as { carriers: { name: string; isActive: boolean }[] };
    const first = carriers.find((c) => c.isActive)!;
    await openAssistant(page);
    await menu(page, 'Find a carrier');
    await pick(page, 'Browse carriers');
    await expect((await current(page)).getByTestId('assistant-chip').first()).toContainText(first.name);
    // Typed text answers the carrier search (it must not open More options first: the search belongs to this reply).
    const word = first.name.split(' ')[0];
    await page.getByTestId('assistant-input').fill(word);
    await page.getByTestId('assistant-send').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await pick(page, first.name);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toContainText(first.name);
    await shot(page, '10-carrier-detail');
    await pick(page, 'Open in Master data', undefined, false);
    await expect(page).toHaveURL(/\/masters\?tab=carriers$/);

    // By route: the lanes and their carriers.
    // On a desktop the window stays open after a link is followed.
    await expect(panel(page)).toBeVisible();
    await typeMenu(page);
    await pick(page, 'Find a carrier');
    await pick(page, 'By route');
    expect((await records(page)).length).toBeGreaterThan(0);
    await pick(page, (await records(page))[0]);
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
    await expect(lastReply(page)).toContainText(`I couldn't find a shipment for “${theirs}”`);
    await expect(lastReply(page).getByTestId('assistant-guide-detail')).toHaveCount(0);
  });

  test('the carrier assistant has its own guided menu, never the shipper options', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByTestId('assistant-open').click();
    await expect(replies(page).first()).toContainText('What can I help you with today?');
    // Carrier options (see carrier-assistant.guided.ui.spec.ts); none of the shipper's.
    const all = await choices(page, replies(page).first());
    expect(all).toContain('Available shipments');
    expect(all.filter((c) => /^(Book a shipment|Find a carrier)$/.test(c))).toHaveLength(0);
  });
});
