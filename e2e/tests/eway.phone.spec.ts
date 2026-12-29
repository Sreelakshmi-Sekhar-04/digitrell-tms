import { USERS, expect, loginUi, test } from './helpers';
import { ewbTrip, generate } from './eway.helpers';

test.describe('E-way bill on a phone (390 x 844)', () => {
  test('the carrier card and the generate drawer fit the screen; the shipper list fits', async ({ page, request }) => {
    const t = await ewbTrip(request, { invoices: [{}, {}] });
    expect((await generate(t.vijay, t.trip.id, t.invoices[0].id)).status()).toBe(201);
    const noSideways = async (where: string) =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(1);

    await loginUi(page, USERS.carrier, `/carrier/shipments/${t.trip.id}`);
    await expect(page.getByTestId('ewb-row').first()).toBeVisible({ timeout: 60_000 });
    await noSideways('carrier e-way bills card');
    await page.getByRole('region', { name: `Invoice ${t.invoiceNumbers[1]}` }).getByRole('button', { name: 'Generate e-way bill' }).click();
    const drawer = page.getByRole('dialog', { name: /E-way bill for invoice/ });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Confirm and generate' })).toBeVisible();
    await noSideways('generate drawer');

    // The next person signs in after the carrier has signed out.
    await drawer.getByRole('button', { name: 'Close' }).first().click();
    await page.getByRole('button', { name: /^Account menu/ }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await loginUi(page, USERS.shipperHead, `/shipments/${t.trip.id}`);
    await expect(page.getByTestId('eway-list')).toBeVisible({ timeout: 60_000 });
    await noSideways('shipper e-way list');
  });
});
