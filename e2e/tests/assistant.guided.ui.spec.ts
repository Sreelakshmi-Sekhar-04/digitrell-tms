import type { Page } from '@playwright/test';
import { USERS, asUser, expect, test } from './helpers';
import { SHIPPER_MENU, card, choose, detail, greetingFor, lastReply, mainMenu, offered, offeredLabels, openAssistant, panel, replies, say, settled, userBubbles } from './chat.helpers';
import { book, refs } from './trips.helpers';

/**
 * The click-first assistant (shipper): a main menu of options, guided steps over real data, grouped booking
 * questions and page links. Run against the fake model (ASSISTANT_FAKE_MODEL=1) for the parts that reach the AI.
 */
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });
const open = (page: Page) => openAssistant(page, USERS.demoHead);
/** The records a list offers, by the number or name each starts with, in order. */
const recordTexts = async (page: Page) => (await offered(page, /SH-\d+/)).allInnerTexts();

test.describe('Guided assistant: chat interactions', () => {
  test('opens on a greeting and the main options; a choice continues without typing', async ({ page }) => {
    await open(page);
    await expect(replies(page).first()).toContainText(greetingFor('Lakshmi'));
    expect(await offeredLabels(page)).toEqual(SHIPPER_MENU);
    await shot(page, '01-welcome-menu');

    await choose(page, 'View shipments');
    await expect(userBubbles(page).last()).toHaveText(/View shipments/);
    await expect(lastReply(page)).toContainText('Which shipments would you like to see?');
    // Each shipments tab is offered with its live count.
    const tabs = await offeredLabels(page);
    for (const tab of ['All', 'Needs action', 'In transit', 'Delivered and billed', 'Closed']) expect(tabs.filter((x) => x === tab), tab).toHaveLength(1);
    await expect(page.getByTestId('assistant-input')).toHaveValue('');
    await shot(page, '02-view-shipments-options');
  });

  test('several steps by clicks, a change of course, and values kept in the conversation', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const closed = (await (await api.get('/trips?tab=closed&days=0')).json()) as { trips: { number: string }[] };
    const transit = (await (await api.get('/trips?tab=transit&days=0')).json()) as { trips: { id: string; number: string }[] };
    await open(page);
    await choose(page, 'View shipments');
    await choose(page, 'In transit');
    await expect((await offered(page)).first()).toContainText(transit.trips[0].number);
    await choose(page, new RegExp(transit.trips[0].number));
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(detail(page)).toContainText(transit.trips[0].number);

    // Earlier choices are history (greyed out) once the chat has moved on; changing course starts from the menu.
    await expect(page.getByTestId('assistant-list-option').filter({ hasText: 'Closed' }).first()).toBeDisabled();
    await mainMenu(page);
    await choose(page, 'View shipments');
    await choose(page, 'Closed');
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect((await offered(page)).first()).toContainText(closed.trips[0].number);
    // Everything chosen so far stays in the chat.
    await expect(userBubbles(page)).toContainText([/View shipments/, /In transit/, new RegExp(transit.trips[0].number), /View shipments/, /Closed/]);
    await shot(page, '03-changed-earlier-choice');

    // Back and Main menu chips.
    await choose(page, 'Main menu');
    await expect(lastReply(page)).toContainText('What would you like to do next?');
    expect(await offeredLabels(page)).toEqual(SHIPPER_MENU);
  });

  test('a typed custom answer: a shipment number answers the open search; unknown text offers the AI', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const all = (await (await api.get('/trips?days=0')).json()) as { trips: { id: string; number: string; status: string }[] };
    const target = all.trips[3];
    await open(page);
    await choose(page, 'Track a shipment');
    await expect(lastReply(page)).toContainText(/on the road|No shipments are on the road/);

    await say(page, target.number);
    const shown = detail(page);
    await expect(shown).toContainText(target.number);
    await expect((await offered(page, 'Open shipment details')).first()).toBeVisible();
    await shot(page, '04-track-typed-number');

    await choose(page, /Track a shipment/);
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await say(page, 'zzz-no-such-thing');
    await expect(lastReply(page)).toContainText("I couldn't find a shipment for “zzz-no-such-thing”");
    // The AI is one tap away for anything the search does not cover.
    await choose(page, 'Ask the assistant instead');
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(userBubbles(page).last()).toHaveText(/zzz-no-such-thing/);
  });

  test('Ask something else offers the AI questions; a tapped question is answered by the AI', async ({ page }) => {
    await open(page);
    await choose(page, 'Ask something else');
    await expect(page.getByTestId('assistant-input')).toBeFocused();
    await choose(page, "What's waiting for my approval?");
    await expect(lastReply(page)).toContainText(/approvals? waiting for you|Nothing is waiting for your approval/);
  });

});

test.describe('Guided assistant: loading and failures', () => {
  // The error case answers 503 on purpose.
  test.use({ allowedConsole: /status of 503/ });

  test('loading, error with Retry, and empty states', async ({ page }) => {
    await open(page);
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
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await page.unroute('**/api/trips?*tab=transit*');

    // Error, then Retry once the service is back.
    await page.route('**/api/carriers', (route) => route.fulfill({ status: 503, body: '{"error":{"code":"DOWN","message":"down"}}' }));
    await mainMenu(page);
    await choose(page, 'Find a carrier');
    await choose(page, 'Browse carriers');
    await expect(lastReply(page).getByTestId('assistant-error')).toContainText("I couldn't load that just now.");
    await shot(page, '06-error-retry');
    await page.unroute('**/api/carriers');
    await lastReply(page).getByTestId('assistant-retry').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect((await offered(page)).first()).toBeVisible();

    // Empty: no shipments in a group.
    await page.route('**/api/trips?*tab=waiting*', (route) =>
      route.fulfill({ json: { trips: [], page: 1, pageSize: 20, total: 0, counts: { all: 0, action: 0, transit: 0, delivered: 0, closed: 0 } } }),
    );
    await mainMenu(page);
    await choose(page, 'Manage bookings');
    await choose(page, 'Finding a carrier');
    await expect(lastReply(page)).toContainText('You have no shipments in finding a carrier right now.');
    await expect((await offered(page, 'Book a shipment')).first()).toBeVisible();
  });
});

test.describe('Guided assistant: an API without the guided booking routes', () => {
  // An API started before this feature (not restarted or redeployed) answers 404 "No such API route.".
  test.use({ allowedConsole: /status of 404|guide\/booking-form is missing/ });

  test('Book a shipment falls back to the assistant and the page instead of an error', async ({ page }) => {
    await page.route('**/api/assistant/guide/**', (route) =>
      route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'No such API route.' } } }),
    );
    await open(page);
    await choose(page, 'Book a shipment');
    await expect(lastReply(page).getByTestId('assistant-error')).toHaveCount(0);
    await expect(lastReply(page)).toContainText("Quick booking isn't available on this server yet");
    await expect((await offered(page, 'Use the booking page')).first()).toBeVisible();
    await shot(page, '25-book-fallback');
    // The AI's own booking form still works.
    await choose(page, 'Book with the assistant');
    // The assistant's own booking still works: it asks its first question.
    await expect(lastReply(page).getByTestId('assistant-error')).toHaveCount(0);
    await expect(lastReply(page)).toContainText(/Contract|Broadcast|[Pp]ick.*up/);
  });
});

test.describe('Guided assistant: application data and navigation', () => {
  test('tracking lists the real shipments on the road and opens the right shipment page', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const transit = (await (await api.get('/trips?tab=transit&days=0')).json()) as { trips: { id: string; number: string }[]; total: number };
    expect(transit.trips.length).toBeGreaterThan(0);
    await open(page);
    await choose(page, 'Track a shipment');
    const list = await offered(page, /SH-\d+/);
    const shown = await list.count();
    expect(shown).toBe(Math.min(6, transit.trips.length));
    for (let i = 0; i < shown; i++)
      await expect(list.nth(i)).toContainText(transit.trips[i].number);

    const target = transit.trips[0];
    await choose(page, new RegExp(target.number));
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await shot(page, '07-track-detail');
    await choose(page, 'Open shipment details');
    await expect(page).toHaveURL(new RegExp(`/shipments/${target.id}$`));
    await expect(panel(page)).toBeVisible(); // on a desktop the chat stays open while the page changes
    await expect(page.getByText(target.number).first()).toBeVisible();
  });

  test('exceptions: a category lists the same shipments as the Shipments view and links to it', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const ex = (await (await api.get('/trips?view=exceptions&days=0')).json()) as { trips: { number: string }[]; total: number };
    await open(page);
    await choose(page, 'View exceptions');
    const groups = await offeredLabels(page);
    for (const c of ['Shipment exceptions', 'Delayed', 'At risk', 'Needs action', 'PODs to review']) expect(groups.filter((x) => x === c), c).toHaveLength(1);
    await choose(page, 'Shipment exceptions');
    if (ex.total === 0) await expect(lastReply(page)).toContainText('No shipments in shipment exceptions');
    else {
      await expect(await offered(page, /SH-\d+/)).toHaveCount(Math.min(6, ex.trips.length));
      await expect((await offered(page)).first()).toContainText(ex.trips[0].number);
      await shot(page, '08-exceptions');
      await choose(page, /^Open /);
      await expect(page).toHaveURL(/\/shipments\?view=exceptions$/);
      await expect(page.getByText('Showing: Shipment exceptions')).toBeVisible();
    }
  });

  test('manage bookings lists the shipments still finding a carrier', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const waiting = (await (await api.get('/trips?tab=waiting&days=0')).json()) as { trips: { number: string; status: string }[]; total: number };
    expect(waiting.trips.every((t) => ['REQUEST_RECEIVED', 'BOOKED', 'QUOTES_REQUESTED'].includes(t.status))).toBe(true);
    await open(page);
    await choose(page, 'Manage bookings');
    await expect((await offered(page, 'Finding a carrier')).first()).toContainText(String(waiting.total));
    await choose(page, 'Finding a carrier');
    if (waiting.total) await expect((await offered(page)).first()).toContainText(waiting.trips[0].number);
    await shot(page, '09-manage-bookings');
  });

  test('find a carrier: browse, search and open a carrier from the real master data', async ({ page, request }) => {
    const api = await asUser(request, USERS.demoHead);
    const { carriers } = (await (await api.get('/carriers')).json()) as { carriers: { name: string; isActive: boolean }[] };
    const first = carriers.find((c) => c.isActive)!;
    await open(page);
    await choose(page, 'Find a carrier');
    await choose(page, 'Browse carriers');
    await expect(lastReply(page).getByTestId('assistant-chip').first()).toContainText(first.name);
    // Typed text answers the carrier search.
    const word = first.name.split(' ')[0];
    await say(page, word);
    // The search lists the match (or opens it when it is the only one).
    if (!(await detail(page).count())) await choose(page, new RegExp(first.name));
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(detail(page)).toContainText(first.name);
    await shot(page, '10-carrier-detail');
    await choose(page, /^Open /);
    await expect(page).toHaveURL(/\/masters\?tab=carriers$/);

    // By route: the lanes and their carriers.
    await mainMenu(page); // the chat is still open over Master data
    await choose(page, 'Find a carrier');
    await choose(page, /By route/);
    await lastReply(page).getByTestId('assistant-chip').first().click(); // the first route
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page)).toContainText(/carrier/);
  });

  test("another company's shipment is never shown", async ({ page, request }) => {
    // A shipment of another shipper (Sunrise Foods), booked for this test.
    const anita = await asUser(request, USERS.shipperHead);
    const theirs = (await book(anita, await refs(anita), { sourcingMode: 'BROADCAST' })).number;
    await open(page);
    await choose(page, 'Track a shipment');
    await say(page, theirs);
    await expect(lastReply(page)).toContainText(`I couldn't find a shipment for “${theirs}”`);
    await expect(detail(page)).toHaveCount(0);
  });

  test('the carrier assistant has its own guided menu, never the shipper options', async ({ page }) => {
    await openAssistant(page, USERS.carrier);
    // Carrier options (see carrier-assistant.guided.ui.spec.ts); none of the shipper's.
    const labels = await offeredLabels(page);
    expect(labels[0]).toBe('Available shipments');
    expect(labels.filter((l) => /Book a shipment|Find a carrier/.test(l ?? ''))).toEqual([]);
  });
});
