import { USERS, asUser, expect, loginUi, test } from './helpers';
import { homeOf } from './home.helpers';

// ui-phone project: 390 x 844, touch.
test.describe('Home on a phone (390 × 844)', () => {
  test('tiles, exceptions as cards and the AI preview fit the screen with no sideways scroll', async ({ page, request }) => {
    const home = await homeOf(await asUser(request, USERS.demoHead));
    await loginUi(page, USERS.demoHead);
    const today = page.getByRole('group', { name: 'Today' });
    await expect(today.getByRole('link')).toHaveCount(4);
    // Every tile is a comfortable touch target.
    for (const tile of await today.getByRole('link').all()) expect((await tile.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    const exceptions = page.getByRole('region', { name: 'Shipment exceptions' });
    // Each exception is one tappable row (a link to the shipment); the old table is gone.
    await expect(exceptions.getByRole('table')).toHaveCount(0);
    await expect(exceptions.getByRole('listitem')).toHaveCount(home.exceptions!.items.length);
    await expect(exceptions.getByRole('link', { name: new RegExp(home.exceptions!.items[0]!.number) })).toBeVisible();
    await expect(page.getByRole('link', { name: /^View AI Insights/ })).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('a tile opens its filtered list and the AI preview opens AI insights', async ({ page }) => {
    await loginUi(page, USERS.shipperHead);
    await page.getByRole('group', { name: 'Today' }).getByRole('link', { name: /^Delayed \/ at risk/ }).click();
    await expect(page).toHaveURL(/\/shipments\?view=late$/);
    await expect(page.getByText('Showing: Delayed or at risk')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    await page.goto('/');
    await page.getByRole('link', { name: /^View AI Insights/ }).click();
    await expect(page).toHaveURL(/\/ai-insights$/);
  });

  test('empty Home fits the phone too', async ({ page }) => {
    await page.route('**/insights/home', (route) =>
      route.fulfill({
        json: {
          firstTime: false, setup: [], errors: {}, activity: [],
          today: { inTransit: 0, movingAsExpected: 0, toAward: 0, toAwardClosingToday: 0, arrivingToday: 0, deliveredToday: 0, delayed: 0, atRisk: 0, podsPending: 0 },
          exceptions: { total: 0, items: [] },
          decisions: { count: 0, approvalsCount: 0, approvalsByKind: {}, rateCardCount: 0, podsPending: 0, items: [] },
        },
      }),
    );
    await loginUi(page, USERS.shipperHead);
    await expect(page.getByText('All shipments are progressing without reported exceptions.')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});
