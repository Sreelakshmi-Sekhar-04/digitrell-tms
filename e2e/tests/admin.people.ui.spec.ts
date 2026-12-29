import type { Page } from '@playwright/test';
import { expect, test, USERS } from './helpers';

/** Platform admin stage 3 in the browser: people search and the read-only support view. */
async function staffLogin(page: Page, email: string) {
  await page.goto('/admin/login');
  await page.getByRole('textbox', { name: 'DigitRell email' }).fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Platform@1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('admin-staff-name')).toBeVisible();
}

test('support staff search people with masked phones and open a read-only support view that asks for a reason first', async ({ page }) => {
  await staffLogin(page, 'support@digitrell.test');
  await page.goto('/admin/people');
  await page.getByTestId('people-q').fill(USERS.demoHead.name);
  await page.getByTestId('people-search').click();
  const row = page.getByTestId('people-row').filter({ hasText: USERS.demoHead.email });
  await expect(row).toBeVisible();
  await expect(row.getByTestId('people-phone')).toContainText('*');
  // Support staff get no action buttons.
  await expect(page.locator('[data-testid^="act-"]')).toHaveCount(0);

  await row.getByRole('link', { name: USERS.demoHead.company }).click();
  await page.getByRole('tab', { name: 'Support view' }).click();
  // Nothing is shown until a reason is given; a short one is refused.
  await expect(page.getByTestId('support-banner')).toHaveCount(0);
  await page.getByTestId('reason-input').fill('hi');
  await page.getByTestId('reason-confirm').click();
  await expect(page.getByRole('dialog')).toContainText('5+ characters');
  await page.getByTestId('reason-input').fill('Customer called about a late shipment');
  await page.getByTestId('reason-confirm').click();
  await expect(page.getByTestId('support-banner')).toContainText('Read-only support view');
  await expect(page.getByTestId('support-banner')).toContainText('Customer called about a late shipment');
  await expect(page.getByTestId('support-shipment-row').first()).toBeVisible();
  await page.getByTestId('support-open-shipment').first().click();
  await expect(page.getByTestId('support-shipment-title')).toBeVisible();
  // No control that changes anything anywhere in the view.
  const buttons = await page.getByTestId('support-view').getByRole('button').allInnerTexts();
  expect(buttons.join('|')).not.toMatch(/cancel trip|edit|approve|award|pay|accept|save|delete|suspend/i);
});

test('a platform admin must give a reason before a people action runs', async ({ page }) => {
  await staffLogin(page, 'admin@digitrell.test');
  await page.goto('/admin/people');
  await page.getByTestId('people-q').fill(USERS.shipperExec.name);
  await page.getByTestId('people-search').click();
  const row = page.getByTestId('people-row').filter({ hasText: USERS.shipperExec.email });
  await expect(row).toBeVisible();
  await row.getByTestId('act-deactivate').click();
  await page.getByTestId('reason-confirm').click();
  await expect(page.getByRole('dialog')).toContainText('5+ characters');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
