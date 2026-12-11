import { USERS, expect, loginUi, test, uniq } from './helpers';

test.describe('Consignee master (shipper desk)', () => {
  test.use({ allowedConsole: /status of 409/ });
  test('add a consignee, and see the duplicate warning instead of a second record', async ({ page }) => {
    const tag = uniq();
    await loginUi(page, USERS.shipperHead, '/masters');
    await page.getByRole('tab', { name: /Consignees/ }).click();
    await expect(page.getByText('FreshMart Retail Pvt Ltd').first()).toBeVisible();
    await page.getByRole('button', { name: /Add consignee/ }).first().click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel(/Consignee or company name|Name/).first().fill(`Kaveri Mart ${tag}`);
    await drawer.getByLabel(/Mobile/).first().fill('9876501234');
    await drawer.getByRole('button', { name: 'Save consignee' }).click();
    await expect(page.getByText(`Kaveri Mart ${tag}`).first()).toBeVisible();

    // Same name again: offered the existing record instead of a duplicate.
    await page.getByRole('button', { name: /Add consignee/ }).first().click();
    await page.getByRole('dialog').getByLabel(/Consignee or company name|Name/).first().fill(`KAVERI MART ${tag}`);
    await page.getByRole('dialog').getByLabel(/Mobile/).first().fill('9876501299');
    await page.getByRole('dialog').getByRole('button', { name: 'Save consignee' }).click();
    await expect(page.getByRole('dialog').getByRole('alert').filter({ hasText: 'already has this name' })).toBeVisible();
    await page.screenshot({ path: `${__dirname}/../../docs/portals/screenshots/shipper-consignee-duplicate.png` });
  });
});
