import { USERS, expect, loginUi, test } from './helpers';
import { ewbTrip, generate } from './eway.helpers';

// E-way bill UI smoke (mock provider): the carrier generates from the booking data, the shipper sees it.

test.describe('E-way bill UI', () => {
  test('carrier checks the booking details and generates; the bill shows with its vehicle; the shipper sees it in the list', async ({ page, request }) => {
    const t = await ewbTrip(request);
    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${t.trip.id}`);
    const section = page.getByRole('region', { name: `Invoice ${t.invoiceNumbers[0]}` });
    await expect(section).toBeVisible({ timeout: 60_000 });
    await expect(section).toContainText('Required');
    await section.getByRole('button', { name: 'Generate e-way bill' }).click();

    const drawer = page.getByRole('dialog', { name: new RegExp(`E-way bill for invoice ${t.invoiceNumbers[0]}`) });
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText('09109100'); // the HSN code taken from the booking
    const km = drawer.getByLabel(/^Distance/);
    await km.fill('300');
    await km.blur();
    const confirm = drawer.getByRole('button', { name: 'Confirm and generate' });
    await expect(confirm).toBeEnabled();
    await confirm.click();

    const row = page.getByTestId('ewb-row').first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row).toContainText(/\d{12}/);
    await expect(row).toContainText(t.fleet!.truck.number.replace(/\s+/g, '').toUpperCase());
    await expect(row.getByRole('button', { name: 'View / print' })).toBeVisible();
    const number = ((await row.textContent()) ?? '').match(/\d{12}/)![0];

    // The next person signs in after the carrier has signed out.
    await page.getByRole('button', { name: /^Account menu/ }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    await loginUi(page, USERS.shipperHead, `/shipments/${t.trip.id}`);
    const list = page.getByTestId('eway-list');
    await expect(list).toBeVisible({ timeout: 60_000 });
    await expect(list).toContainText(number);
    await expect(list.getByRole('button', { name: 'View / print' })).toBeVisible();
  });

  test('an accounts user sees the bills but no Generate button', async ({ page, request }) => {
    const t = await ewbTrip(request);
    expect((await generate(t.vijay, t.trip.id, t.invoiceId)).status()).toBe(201);
    await loginUi(page, USERS.carrierAccounts, `/carrier/shipments/${t.trip.id}`);
    await expect(page.getByTestId('ewb-row').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Generate e-way bill' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Update vehicle' })).toHaveCount(0);
  });
});
