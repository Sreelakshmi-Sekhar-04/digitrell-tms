import type { Page } from '@playwright/test';
import { expect, test } from './helpers';
import { API_URL } from '../test-env';

/** Platform admin stage 4 in the browser: staff menu by role, masters, audit and health pages. */
async function staffLogin(page: Page, email: string) {
  await page.goto('/admin/login');
  await page.getByRole('textbox', { name: 'DigitRell email' }).fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Platform@1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('admin-staff-name')).toBeVisible();
}

test('support staff see no Staff menu and no change buttons, but can read masters, audit and health', async ({ page }) => {
  await staffLogin(page, 'support@digitrell.test');
  await expect(page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Staff' })).toHaveCount(0);
  await page.goto('/admin/staff');
  await expect(page.getByText('Platform admins only')).toBeVisible();
  await page.goto('/admin/masters');
  await expect(page.getByTestId('truck-row').first()).toBeVisible();
  await expect(page.getByTestId('truck-add')).toHaveCount(0);
  await page.goto('/admin/audit');
  await expect(page.getByTestId('audit-row').first()).toBeVisible();
  await page.goto('/admin/health');
  await expect(page.getByTestId('health-api')).toContainText('Up');
  await expect(page.getByTestId('health-db')).toContainText('Up');
  await expect(page.getByTestId('health-migration')).toContainText(/\d{14}_/);
});

test('a platform admin adds a body type with a reason and it shows in the list and the audit', async ({ page }) => {
  await staffLogin(page, 'admin@digitrell.test');
  await page.goto('/admin/masters');
  const name = `UI body ${Date.now().toString(36)}`;
  await page.getByTestId('body-add').click();
  await page.getByTestId('master-name').fill(name);
  await page.getByTestId('reason-input').fill('Added for a new carrier');
  await page.getByTestId('reason-confirm').click();
  const row = page.getByTestId('body-row').filter({ hasText: name });
  await expect(row).toBeVisible();
  // Rename and Delete appear only once the type is switched off.
  await expect(row.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Switch off' }).click();
  await page.getByTestId('reason-input').fill('Not offered yet');
  await page.getByTestId('reason-confirm').click();
  await expect(row.getByRole('button', { name: 'Delete' })).toBeVisible();
  await expect(row.getByRole('button', { name: 'Rename' })).toBeVisible();
  await page.goto('/admin/audit');
  await page.getByTestId('audit-action').selectOption('MASTER_BODY_TYPE_ADDED');
  await page.getByTestId('audit-apply').click();
  await expect(page.getByTestId('audit-row').first()).toContainText('Added for a new carrier');
  await page.goto('/admin/staff');
  await expect(page.getByTestId('staff-row').first()).toBeVisible();
});

test('a new staff member opens the invite link, sets a password and signs in', async ({ page }) => {
  const api = page.request;
  const email = `ui-${Math.random().toString(36).slice(2, 7)}@digitrell.test`;
  expect((await api.post(`${API_URL}/platform/auth/login`, { data: { email: 'admin@digitrell.test', password: 'Platform@1234' } })).status()).toBe(200);
  const res = await api.post(`${API_URL}/platform/staff`, { data: { email, name: 'UI Invitee', role: 'SUPPORT', reason: 'Joining the support rota' } });
  expect(res.status()).toBe(201);
  const { invitePath } = await res.json();
  expect(invitePath).toMatch(/^\/admin\/invite\//);
  await page.context().clearCookies();
  await page.goto(invitePath);
  await page.getByTestId('invite-password').fill('Staff@Pass1234');
  await page.getByRole('button', { name: 'Set password' }).click();
  await expect(page.getByTestId('invite-done')).toBeVisible();
  await page.goto('/admin/login');
  await page.getByRole('textbox', { name: 'DigitRell email' }).fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Staff@Pass1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('admin-staff-name')).toBeVisible();
});
