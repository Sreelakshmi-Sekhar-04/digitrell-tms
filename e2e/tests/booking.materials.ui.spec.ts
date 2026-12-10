import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { reportAt } from './trips.helpers';

const field = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));

test.describe('Booking form: materials', () => {
  test('two rows, oversized needs dimensions, review lists each line, then confirm', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await page.getByRole('button', { name: 'Clear' }).click();
    await field(page, 'Pickup').selectOption({ label: 'Ambattur DC, Chennai' });
    await field(page, 'Drop').selectOption({ label: 'Hosur Plant, Bengaluru' });
    await field(page, 'Weight').fill('12');
    await field(page, 'Reporting time').fill(reportAt());
    await page.getByText('32 ft MXL', { exact: true }).click();

    await field(page, 'Material name').fill('Machine frames');
    await field(page, 'Qty').fill('4');
    await page.getByLabel(/^Unit/).first().selectOption('Crates');
    await page.getByRole('button', { name: '+ Add material' }).click();
    await field(page, 'Material name').nth(1).fill('Spare rollers');
    await field(page, 'Qty').nth(1).fill('25');
    await page.getByLabel(/^Unit/).nth(2).selectOption('Pieces'); // row 2 package unit (row 1 has two unit selects)
    await page.getByRole('checkbox', { name: /Oversized/ }).check();
    await page.getByRole('radio', { name: /^Contract/ }).check(); // how to find a carrier is required; the suggested carrier is pre-ticked

    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByText('Enter the length.').first()).toBeVisible();
    await expect(page.getByText('Enter the length.')).toHaveCount(2);
    await expect(page.getByText('Enter the width.')).toHaveCount(2);
    await expect(page.getByText('Enter the height.')).toHaveCount(2);

    for (const [i, [l, w, h]] of [['320', '110', '140'], ['120', '30', '30']].entries()) {
      await field(page, 'Length').nth(i).fill(l);
      await field(page, 'Width').nth(i).fill(w);
      await field(page, 'Height').nth(i).fill(h);
    }
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByText('Machine frames – 4 Crates (320×110×140 cm)')).toBeVisible();
    await expect(page.getByText('Spare rollers – 25 Pieces (120×30×30 cm)')).toBeVisible();
    await expect(page.getByText(/12 t · 32 ft MXL · Oversized/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm and offer the shipment' }).click();
    await expect(page).toHaveURL(/\/shipments\/[a-z0-9]+$/);
    await expect(page.getByRole('list', { name: 'Materials' }).getByText('Machine frames – 4 Crates (320×110×140 cm)')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('Oversized / dimension-sensitive cargo')).toBeVisible();
  });
});
