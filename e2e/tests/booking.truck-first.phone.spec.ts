import { expect, test } from './helpers';
import { carrierRows, chooseMethod, chooseRoute, fillDetails, openBooking, pickTruck, tickContract } from './booking.form.helpers';

test.describe('Book a shipment on a phone: method, route, trucks, details', () => {
  test('every step fits 390px with 44px targets and no sideways scroll', async ({ page }) => {
    await openBooking(page);
    const noSideways = async (where: string) =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), where).toBe(true);
    await noSideways('method');
    for (const name of [/^Contract/, /^Broadcast/]) {
      const box = await page.getByRole('radio', { name }).locator('xpath=ancestor::label').boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
    await chooseMethod(page, 'Contract');
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    const cards = page.getByTestId('truck-suggestion');
    await expect(cards.first()).toBeVisible();
    await noSideways('trucks');
    for (const h of await cards.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
    await pickTruck(page, '32ft MXL');
    await fillDetails(page);
    await expect(carrierRows(page)).toHaveCount(3);
    await tickContract(page, 'Kaveri Roadlines');
    await noSideways('details and carriers');
    for (const h of await carrierRows(page).locator('label').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
  });
});
