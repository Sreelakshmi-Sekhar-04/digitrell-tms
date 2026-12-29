import { USERS, asUser, expect, loginUi, test } from './helpers';
import { integration, refs } from './trips.helpers';
import { deliveredTrip, homeOf, tripOnTheRoad, tripsInView, type HomeResponse } from './home.helpers';

const PAGE_SIZE = 20;

/** A Home with nothing live and nothing waiting, for the empty-state checks (the data is mocked; the page is real). */
const EMPTY_HOME: HomeResponse & Record<string, unknown> = {
  firstTime: false,
  setup: [],
  today: { inTransit: 0, movingAsExpected: 0, toAward: 0, toAwardClosingToday: 0, arrivingToday: 0, deliveredToday: 0, delayed: 0, atRisk: 0, podsPending: 0 },
  exceptions: { total: 0, items: [] },
  decisions: { count: 0, approvalsCount: 0, approvalsByKind: {}, rateCardCount: 0, podsPending: 0, items: [] },
  activity: [],
  errors: {},
};

test.describe('Home: live tiles, exceptions, AI preview', () => {
  let delayedNumber = '';

  test.beforeAll(async ({ playwright }) => {
    // Seed a delayed trip, an at-risk trip and a delivered one so every tile has something behind it.
    const ctx = await playwright.request.newContext();
    const anita = await asUser(ctx, USERS.shipperHead);
    const r = await refs(anita);
    delayedNumber = (await tripOnTheRoad(ctx, anita, r, 'delayed')).number;
    await tripOnTheRoad(ctx, anita, r, 'at_risk');
    const delivered = await deliveredTrip(ctx, anita, r);
    await integration.pod(ctx, delivered.number, { qrMatched: false }); // a POD only counts once uploaded; QR mismatch keeps it waiting for review
    await ctx.dispose();
  });

  const TILES = [
    { label: /^Quotes to award/, view: 'to_award', chip: 'Quotes to award', count: (h: HomeResponse) => h.today!.toAward },
    { label: /^In transit/, view: 'in_transit', chip: 'In transit', count: (h: HomeResponse) => h.today!.inTransit },
    { label: /^Delayed \/ at risk/, view: 'late', chip: 'Delayed or at risk', count: (h: HomeResponse) => h.today!.delayed + h.today!.atRisk },
    { label: /^PODs to review/, view: 'pods_pending', chip: 'PODs to review', count: (h: HomeResponse) => h.today!.podsPending },
  ];

  for (const tile of TILES) {
    test(`the "${tile.chip}" tile shows its count and opens /shipments?view=${tile.view}`, async ({ page, request }) => {
      const anita = await asUser(request, USERS.shipperHead);
      const home = await homeOf(anita);
      const { total } = await tripsInView(anita, tile.view);
      expect(total, 'the tile count and the list behind it must agree').toBe(tile.count(home));

      await loginUi(page, USERS.shipperHead);
      const link = page.getByRole('group', { name: 'Today' }).getByRole('link', { name: tile.label });
      await expect(link).toContainText(String(tile.count(home)));
      await link.click();

      await expect(page).toHaveURL(new RegExp(`/shipments\\?view=${tile.view}$`));
      await expect(page.getByText(`Showing: ${tile.chip}`)).toBeVisible();
      const rows = page.getByRole('table', { name: 'Shipments' }).getByRole('row');
      // With nothing behind the tile (no quoted trip right now) the page shows its empty state, not a table.
      if (total > 0) await expect(rows).toHaveCount(Math.min(total, PAGE_SIZE) + 1); // + header row
      await page.getByRole('button', { name: 'Clear' }).first().click();
      await expect(page).not.toHaveURL(/view=/);
      await expect(page.getByText(/^Showing:/)).toHaveCount(0);
    });
  }

  test('a delayed trip is listed under View all in Shipment exceptions with its Delayed pill', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const home = await homeOf(anita);
    await loginUi(page, USERS.shipperHead);
    const exceptions = page.getByRole('region', { name: 'Shipment exceptions' });
    await expect(exceptions.getByRole('link', { name: `View all (${home.exceptions!.total})` })).toBeVisible();
    // Rows on the card are the top ones, each shipment once, worst first; the worst is a delay (we seeded one).
    const first = home.exceptions!.items[0]!;
    expect(first.types[0]).toBe('DELAYED');
    await expect(exceptions.getByRole('link', { name: new RegExp(first.number) }).getByText('Running late', { exact: true })).toBeVisible();
    const numbers = home.exceptions!.items.map((e) => e.number);
    expect(new Set(numbers).size).toBe(numbers.length);

    await exceptions.getByRole('link', { name: /^View all/ }).click();
    await expect(page).toHaveURL(/\/shipments\?view=exceptions$/);
    await expect(page.getByRole('table', { name: 'Shipments' }).getByRole('row', { name: new RegExp(delayedNumber) })).toBeVisible();
  });

  test('an exception row is a link to that shipment', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const first = (await homeOf(anita)).exceptions!.items[0]!;
    await loginUi(page, USERS.shipperHead);
    await page.getByRole('region', { name: 'Shipment exceptions' }).getByRole('link', { name: new RegExp(first.number) }).click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${first.tripId}$`));
  });

  test('the AI insights rail lists the open insights; opening one shows its problem and fix', async ({ page }) => {
    await loginUi(page, USERS.demoHead); // the demo company has the history that raises insights
    const rail = page.getByRole('complementary', { name: 'AI insights' });
    await expect(rail.getByRole('heading', { name: /^AI insights · [1-9]\d* open$/ })).toBeVisible();
    const first = rail.getByRole('button', { name: /\. Problem and fix$/ }).first();
    const title = (await first.getByRole('heading', { level: 3 }).innerText()).trim();
    await first.click();
    await expect(page.getByRole('dialog')).toContainText(title);
  });
});

test.describe('Home: empty states', () => {
  test('nothing live: tiles show zero with their quiet notes; each section says so', async ({ page }) => {
    await page.route('**/insights/home', (route) => route.fulfill({ json: EMPTY_HOME }));
    await page.route('**/insights/feed', (route) => route.fulfill({ json: { insights: [] } }));
    await loginUi(page, USERS.shipperHead);

    const today = page.getByRole('group', { name: 'Today' });
    await expect(today.getByRole('link')).toHaveCount(4);
    for (const note of ['Nothing on the road', 'None late or at risk', 'All reviewed']) await expect(today.getByText(note)).toBeVisible();
    await expect(today.getByText('Nothing to award')).toBeVisible();
    await expect(page.getByText('Nothing waiting for you.')).toBeVisible();
    await expect(page.getByText('Nothing needs you right now.')).toBeVisible();
    const exceptions = page.getByRole('region', { name: 'Shipment exceptions' });
    await expect(exceptions.getByText('All shipments are progressing without reported exceptions.')).toBeVisible();
    await expect(exceptions.getByRole('link', { name: /^View all/ })).toHaveCount(0);
    const rail = page.getByRole('complementary', { name: 'AI insights' });
    await expect(rail.getByRole('heading', { name: 'AI insights · 0 open' })).toBeVisible();
    await expect(rail.getByText('No open insights right now.')).toBeVisible();
    await expect(rail.getByRole('button', { name: /Problem and fix$/ })).toHaveCount(0);
    // The empty tiles still work.
    await today.getByRole('link', { name: /^In transit/ }).click();
    await expect(page).toHaveURL(/\/shipments\?view=in_transit$/);
  });

  test('a section that fails shows its own retry card while the rest of Home still renders', async ({ page }) => {
    await page.route('**/insights/home', (route) =>
      route.fulfill({ json: { ...EMPTY_HOME, exceptions: null, errors: { exceptions: 'Could not load this section.' } } }),
    );
    await loginUi(page, USERS.shipperHead);
    await expect(page.getByRole('heading', { name: 'Shipment exceptions' })).toBeVisible();
    await expect(page.getByText("Couldn't load this section.")).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Today' })).toBeVisible();
  });

  test('a first-time shipper (no shipments) sees the checklist and none of the live sections', async ({ page, request }) => {
    const meera = await asUser(request, USERS.otherShipper);
    test.skip(!(await homeOf(meera)).firstTime, 'this company already has shipments in the shared test database');
    await loginUi(page, USERS.otherShipper);
    await expect(page.getByRole('heading', { name: 'Set up in five steps' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Today' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Shipment exceptions' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^View AI Insights/ })).toHaveCount(0);
  });
});
