import type { Page } from '@playwright/test';
import { asUser, expect, test, uniq, USERS } from './helpers';

/** Platform admin in the browser: a carrier a shipper added is approved and gets its login. */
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
  return `33${pan}1Z5`;
};
const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('a platform admin finds a waiting carrier and approves it, at phone width and with the keyboard', async ({ page, request }) => {
  const tag = uniq();
  const name = `Uitest Waiting ${tag}`;
  const anita = await asUser(request, USERS.shipperHead);
  expect((await anita.post('/carriers', { name, phone: `98${Math.floor(10000000 + Math.random() * 89999999)}` })).status()).toBe(201);

  await staffLogin(page, 'admin@digitrell.test');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/accounts');
  await page.getByTestId('waiting-banner').getByRole('button', { name: 'Show them' }).click();
  await page.getByTestId('accounts-search').fill(name);
  await expect(page.getByTestId('account-row')).toHaveCount(1);
  await expect(page.getByTestId('account-row')).toContainText('Waiting for approval');
  await page.getByTestId('account-row').getByRole('link').click();

  await expect(page.getByTestId('added-by')).toContainText(USERS.shipperHead.company);
  await expect(page.getByTestId('unverified-note')).toContainText('are not verified. Other shippers may have given a different mobile');
  await expect(page.getByTestId('approve-admin-phone')).toHaveValue('');
  await page.getByTestId('approve-submit').click();
  await expect(page.getByText('Enter how you verified this carrier.')).toBeVisible();
  await expect(page.getByText('Enter the GSTIN.')).toBeVisible();
  await expect(page.getByText('Enter the owner name.')).toBeVisible();
  await page.getByTestId('approve-gstin').fill(gstin());
  await page.getByTestId('approve-admin-name').fill(`Owner ${tag}`);
  await page.getByTestId('approve-admin-email').fill(`owner-${tag}@uiapprove-${tag}.test`);
  await page.getByTestId('approve-note').fill('Visited the office');
  // A name already in use is shown, and continues only once ticked. The name is this test's own second carrier: a second
  // company called like a seeded one would stay in Anita's list and be picked by name in later tests.
  const twin = `Uitest Twin ${tag}`;
  expect((await anita.post('/carriers', { name: twin, phone: `98${Math.floor(10000000 + Math.random() * 89999999)}` })).status()).toBe(201);
  await page.getByTestId('approve-name').fill(twin);
  await page.getByTestId('approve-admin-email').press('Enter');
  await expect(page.getByTestId('duplicate-name')).toContainText('Same name already on DigitRell');
  expect(await noSidewaysScroll(page)).toBe(true);
  await page.getByTestId('approve-submit').click();
  await expect(page.getByText('Tick the box to say this is a different company.')).toBeVisible();
  await page.getByTestId('confirm-duplicate').press('Space');
  await page.getByTestId('approve-admin-email').press('Enter');

  await expect(page.getByTestId('approve-success')).toContainText(`Owner ${tag}`);
  await expect(page.getByTestId('invite-link')).toContainText('/invite/');
  await expect(page.getByTestId('approval-card')).toHaveCount(0);
  expect(await noSidewaysScroll(page)).toBe(true);
});

test('support staff see who added a waiting carrier but cannot approve it', async ({ page, request }) => {
  const name = `Uitest Readonly ${uniq()}`;
  const anita = await asUser(request, USERS.shipperHead);
  const res = await anita.post('/carriers', { name, phone: `98${Math.floor(10000000 + Math.random() * 89999999)}` });
  const id = (await res.json()).carrier.id as string;
  await staffLogin(page, 'support@digitrell.test');
  await page.goto(`/admin/accounts/${id}`);
  await expect(page.getByTestId('added-by')).toContainText(USERS.shipperHead.company);
  await expect(page.getByTestId('approve-submit')).toHaveCount(0);
});
