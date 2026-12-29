import { readFileSync } from 'fs';
import { knownTrips } from './carrier.reports.helpers';
import { USERS, expect, loginUi, test } from './helpers';

test.describe('Carrier reports screen', () => {
  let n: ReturnType<typeof knownTrips>;
  test.beforeAll(() => {
    n = knownTrips();
  });

  test('figures, lanes, scorecard and export for the chosen period, by keyboard too', async ({ page }) => {
    await loginUi(page, USERS.carrier, '/carrier/reports');
    await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
    await expect(page.getByTestId('report-kpi')).toHaveCount(4);

    const period = page.getByLabel('Period');
    await period.focus();
    await page.keyboard.press('ArrowDown'); // This month → Last month
    await expect(period).toHaveValue('last-month');

    const lanes = page.getByRole('list', { name: 'Margin by lane' });
    await expect(lanes.getByRole('listitem').filter({ hasText: `${n.from} → ${n.to}` })).toContainText('32.5%');
    const unknown = lanes.getByRole('listitem').filter({ hasText: `${n.from} → ${n.noCost}` });
    await expect(unknown).toContainText('Not known');
    await expect(unknown).toContainText('1 left out, cost not known');

    const row = page.getByRole('table', { name: 'Shipper scorecard' }).getByRole('row').filter({ hasText: n.shipper });
    await expect(row).toContainText('50%');
    await expect(row).toContainText('Pays in 10 days');
    await expect(page.getByRole('region', { name: 'Average margin' })).toContainText('left out, cost not known');

    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export (CSV)' }).press('Enter');
    const file = await download;
    expect(file.suggestedFilename()).toBe('carrier-report-last-month.csv');
    expect(readFileSync(await file.path(), 'utf8')).toContain(`'${n.shipper},3,50,3,10`);
  });

  test('accounts sees money only', async ({ page }) => {
    await loginUi(page, USERS.carrierAccounts, '/carrier/reports');
    await page.getByLabel('Period').selectOption('last-month');
    const table = page.getByRole('table', { name: 'Shipper scorecard' });
    await expect(table.getByRole('row').filter({ hasText: n.shipper })).toContainText('Pays in 10 days');
    await expect(table.getByRole('columnheader', { name: 'On time' })).toHaveCount(0);
    await expect(table.getByRole('columnheader', { name: 'POD days' })).toHaveCount(0);
  });

  test('phone width has no sideways page scroll', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await loginUi(page, USERS.carrier, '/carrier/reports');
    await page.getByLabel('Period').selectOption('last-month');
    await expect(page.getByRole('list', { name: 'Margin by lane' })).toContainText(n.from);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test('loading, empty and error states', async ({ page }) => {
    let fail = true;
    await page.route('**/api/carrier/reports?*', async (route) => {
      await new Promise((r) => setTimeout(r, 500));
      if (fail) return route.abort();
      return route.fulfill({
        json: {
          period: { key: 'month', label: 'This month' },
          moneyOnly: false,
          kpis: {
            billed: { amount: 0, trips: 0 },
            margin: { pct: null, trips: 0, unknown: 0, floorPct: 8 },
            unbilled: { amount: 0, trips: 0, late: 0, lateAfterDays: 3 },
            overdue: { amount: 0, invoices: 0, shippers: 0 },
          },
          lanes: [],
          shippers: [],
        },
      });
    });
    await loginUi(page, USERS.carrier, '/carrier/reports');
    await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible();
    await expect(page.getByRole('heading', { name: "Couldn't load reports" })).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'No shipments won in this period' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'No shipper activity in this period' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Average margin' })).toContainText('Not known');
  });

  test.use({ allowedConsole: /ERR_FAILED|Failed to load resource/ });
});
