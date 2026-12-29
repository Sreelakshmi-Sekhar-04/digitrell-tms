import { USERS, expect, loginUi, test } from './helpers';

test.describe('Carrier activity log screen', () => {
  test('opens from Reports, filters, exports and fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginUi(page, USERS.carrier, '/carrier/reports');
    await page.getByRole('link', { name: 'Activity log' }).click();
    await expect(page.getByRole('heading', { name: 'Activity log', level: 1 })).toBeVisible();
    await page.getByLabel('Action type').selectOption('fleet');
    await page.getByLabel('Shipment number').fill('SH-000000');
    await expect(page.getByRole('heading', { name: 'Nothing in this view' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).press('Enter');
    expect((await download).suggestedFilename()).toBe('activity-log.csv');
    await page.getByRole('link', { name: '← Reports' }).click();
    await expect(page).toHaveURL(/\/carrier\/reports$/);
  });
});
