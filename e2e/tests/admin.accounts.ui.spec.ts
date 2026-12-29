import type { Page } from '@playwright/test';
import { asUser, expect, test, uniq, USERS } from './helpers';

/** Platform admin stage 2 in the browser: onboard a carrier, set up its series, suspend and reactivate it. */
async function staffLogin(page: Page, email: string) {
  await page.goto('/admin/login');
  await page.getByRole('textbox', { name: 'DigitRell email' }).fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Platform@1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('admin-staff-name')).toBeVisible();
}
const gstin = () => {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pan = `${Array.from({ length: 5 }, () => L[Math.floor(Math.random() * L.length)]).join('')}${Math.floor(1000 + Math.random() * 9000)}${L[Math.floor(Math.random() * L.length)]}`;
  return { pan, gstin: `33${pan}1Z5` };
};

test('a platform admin onboards a carrier, sets its LR series, then suspends and reactivates it', async ({ page }) => {
  const tag = uniq();
  const g = gstin();
  const name = `Uitest Carrier ${tag}`;
  await staffLogin(page, 'admin@digitrell.test');
  await page.goto('/admin/accounts');
  await page.getByTestId('new-account').click();

  // Validation first: an empty form and a bad GSTIN keep what was typed and say what is wrong.
  await page.getByTestId('f-type').selectOption('CARRIER');
  await page.getByTestId('create-submit').click();
  await expect(page.getByText('Enter the company name.')).toBeVisible();
  await expect(page.getByText('Enter the GSTIN.')).toBeVisible();
  await page.getByTestId('f-name').fill(name);
  await page.getByTestId('f-gstin').fill('12345');
  await page.getByTestId('create-submit').click();
  await expect(page.getByText('Enter a 15-character GSTIN')).toBeVisible();
  await expect(page.getByTestId('f-name')).toHaveValue(name);

  await page.getByTestId('f-gstin').fill(g.gstin);
  await page.getByTestId('f-pan').fill(g.pan);
  await page.getByTestId('f-admin-name').fill(`Owner ${tag}`);
  await page.getByTestId('f-admin-email').fill(`owner-${tag}@uitest-${tag}.test`);
  await page.getByTestId('create-submit').click();
  await expect(page.getByTestId('create-success')).toBeVisible();
  await expect(page.getByTestId('invite-link')).toContainText('/invite/');
  await page.getByRole('link', { name: 'Open the account' }).click();

  // Setup tab: Onboarding, checklist, series.
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText('Onboarding', { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('checklist').locator('li[data-done="false"]')).toHaveCount(4);
  await page.getByTestId('lr-series-prefix').fill('UT');
  await page.getByTestId('lr-series-next').fill('5');
  await page.getByTestId('lr-series-save').click();
  await expect(page.getByTestId('lr-series')).toContainText('UT-000005');
  await page.getByTestId('lr-series-next').fill('2');
  await page.getByTestId('lr-series-save').click();
  await expect(page.getByText('cannot go down')).toBeVisible();

  // Users tab: the invited admin, with a resend button.
  await page.getByRole('tab', { name: /Users/ }).click();
  await expect(page.getByTestId('user-row')).toHaveCount(1);
  await page.getByTestId('resend-invite').click();
  await expect(page.getByTestId('invite-link')).toBeVisible();

  // Status tab: the reason is required; then the banner shows; reactivate clears it.
  await page.getByRole('tab', { name: 'Status' }).click();
  await expect(page.getByTestId('suspend-impact')).toContainText('not offered any new load');
  await page.getByTestId('suspend-open').click();
  await page.getByTestId('suspend-confirm').click();
  await expect(page.getByText('Say why the account is suspended')).toBeVisible();
  await page.getByTestId('suspend-reason').fill('Insurance papers expired');
  await page.getByTestId('suspend-confirm').click();
  await expect(page.getByTestId('suspended-banner')).toContainText('Insurance papers expired');
  await page.getByTestId('reactivate').click();
  await expect(page.getByTestId('suspended-banner')).toHaveCount(0);

  // The list finds it by search.
  await page.goto('/admin/accounts');
  await page.getByTestId('accounts-search').fill(name);
  await expect(page.getByTestId('account-row')).toHaveCount(1);
  await expect(page.getByTestId('account-row')).toContainText('Onboarding');
});

test('support staff see accounts but have no way to onboard, save or suspend', async ({ page }) => {
  await staffLogin(page, 'support@digitrell.test');
  await page.goto('/admin/accounts');
  await expect(page.getByTestId('accounts-table')).toBeVisible();
  await expect(page.getByTestId('new-account')).toHaveCount(0);
  await page.getByTestId('account-row').first().getByRole('link').click();
  await expect(page.getByTestId('profile-save')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Status' }).click();
  await expect(page.getByTestId('suspend-open')).toHaveCount(0);
});

test('onboarding a name a waiting carrier already has points to it and needs a tick to continue', async ({ page, request }) => {
  const tag = uniq();
  const name = `Uitest Twin ${tag}`;
  const anita = await asUser(request, USERS.shipperHead);
  const res = await anita.post('/carriers', { name, phone: `98${Math.floor(10000000 + Math.random() * 89999999)}` });
  const id = (await res.json()).carrier.id as string;
  const g = gstin();
  await staffLogin(page, 'admin@digitrell.test');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/accounts/new');
  await page.getByTestId('f-type').selectOption('CARRIER');
  await page.getByTestId('f-name').fill(name);
  await page.getByTestId('f-gstin').fill(g.gstin);
  await page.getByTestId('f-admin-name').fill(`Owner ${tag}`);
  await page.getByTestId('f-admin-email').fill(`owner-${tag}@uitwin-${tag}.test`);
  await page.getByTestId('create-submit').click();
  await expect(page.getByTestId('duplicate-name')).toContainText('approve that one instead');
  await expect(page.getByTestId('open-waiting')).toHaveAttribute('href', `/admin/accounts/${id}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByTestId('create-submit').click();
  await expect(page.getByText('Tick the box to say this is a different company.')).toBeVisible();
  await page.getByTestId('confirm-duplicate').press('Space');
  await page.getByTestId('f-admin-email').press('Enter');
  await expect(page.getByTestId('create-success')).toBeVisible();
});
