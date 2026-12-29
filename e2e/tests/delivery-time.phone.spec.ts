import path from 'path';
import { expect, test } from './helpers';
import { chooseMethod, chooseRoute, field, fillDetails, openBooking, pickTruck } from './booking.form.helpers';

test('phone: the booking page shows the expected delivery without sideways scrolling', async ({ page }) => {
  await openBooking(page);
  await chooseMethod(page, 'Broadcast');
  await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
  await pickTruck(page);
  await fillDetails(page);
  const expected = field(page, 'Expected delivery');
  await expect(expected).toHaveValue(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expected.scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(__dirname, '..', '..', 'docs', 'shipper', 'screenshots', 'delivery-time', 'phone-booking.png'), fullPage: true });
});
