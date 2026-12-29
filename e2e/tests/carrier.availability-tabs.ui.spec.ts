import { USERS, expect, loginUi, test } from './helpers';
import { freshFleet } from './lr.helpers';

const SHOTS = 'test-results/shots';

test.describe('Availability: Trucks and Drivers tabs with filters', () => {
  test('tabs keep the URL; every filter narrows the rows; clear; phone drawer', async ({ page, request }) => {
    const own = await freshFleet(request); // a driver this test can search for by name
    await loginUi(page, USERS.carrierTraffic, '/carrier/fleet/availability');
    const rows = page.getByTestId('avail-row');
    const shown = page.getByTestId('avail-showing');
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('tab', { name: /^Trucks \(\d+ of \d+ free\)/ })).toHaveAttribute('aria-selected', 'true');
    const all = await rows.count();
    await expect(shown).toHaveText(new RegExp(`Showing ${all} of ${all} trucks`));

    // Truck filters
    await page.getByTestId('avail-status-BLOCKED').click();
    await expect.poll(async () => await rows.count()).toBeLessThan(all);
    await expect(rows.first()).toHaveAttribute('data-status', 'BLOCKED');
    await expect(page).toHaveURL(/ts=BLOCKED/);
    await page.getByTestId('avail-status-BLOCKED').click(); // off again
    await expect(rows).toHaveCount(all);
    await page.getByTestId('avail-status-FREE').click();
    await page.getByTestId('avail-status-BLOCKED').click(); // several at once
    expect(await rows.count()).toBeGreaterThan(0);
    await page.getByTestId('avail-clear').click();
    await expect(rows).toHaveCount(all);
    await page.getByTestId('avail-type').selectOption('19ft');
    await expect.poll(async () => await rows.count()).toBeLessThan(all);
    expect(await rows.count()).toBeGreaterThan(0);
    await page.getByTestId('avail-clear').click();
    await page.getByTestId('avail-capacity').fill('1000');
    await expect(page.getByTestId('avail-empty')).toContainText('No truck matches these filters');
    await page.getByTestId('avail-empty').getByRole('button', { name: 'Clear' }).click();
    await expect(rows).toHaveCount(all);
    await page.getByTestId('avail-search').fill('QW 8841');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('MH 12 QW 8841');
    await page.screenshot({ path: `${SHOTS}/availability-trucks-1440.png`, fullPage: true });

    // Tab switch keeps its filters in the URL, and a reload keeps the tab.
    await page.getByRole('tab', { name: /^Drivers/ }).click();
    await expect(page).toHaveURL(/tab=drivers/);
    await expect(page.getByTestId('avail-filters-drivers')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('tab', { name: /^Drivers/ })).toHaveAttribute('aria-selected', 'true');
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    const drivers = await rows.count();
    await page.getByTestId('avail-status-BLOCKED').click();
    await expect.poll(async () => await rows.count()).toBeLessThan(drivers);
    await page.getByTestId('avail-clear').click();
    await page.getByTestId('avail-licence').selectOption({ index: 1 });
    expect(await rows.count()).toBeGreaterThan(0);
    await page.getByTestId('avail-clear').click();
    await page.getByTestId('avail-search').fill(own.driver.name.toLowerCase());
    await expect(rows).toHaveCount(1);
    await page.getByTestId('avail-search').fill('');
    await page.getByTestId('avail-expiring').click();
    await expect(page).toHaveURL(/dx=1/);
    await page.getByTestId('avail-clear').click();
    await expect(rows).toHaveCount(drivers);
    await page.screenshot({ path: `${SHOTS}/availability-drivers-1440.png`, fullPage: true });

    // Phone: tabs full width, filters in the drawer, no sideways scroll.
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/carrier/fleet/availability?tab=drivers');
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('avail-filters-open')).toHaveText('Filters');
    await page.getByTestId('avail-status-BLOCKED').click(); // the status tiles sit above the list, outside the drawer
    await page.getByTestId('avail-filters-open').click();
    await page.getByTestId('avail-search').fill('selvam');
    await page.getByTestId('avail-filters-done').click();
    await expect(page.getByTestId('avail-filters-open')).toHaveText('Filters (2)');
    await expect(rows).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/availability-drivers-390.png`, fullPage: true });
    await page.goto('/carrier/fleet/availability?tab=trucks');
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/availability-trucks-390.png`, fullPage: true });
  });
});
