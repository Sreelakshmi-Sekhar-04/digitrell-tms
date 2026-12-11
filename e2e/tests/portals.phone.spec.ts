import path from 'path';
import { USERS, expect, loginUi, test } from './helpers';
import { PNG, PORTAL, driveToDrop, portalTrip } from './portals.helpers';

// Driver and consignee portals on a phone (390 × 844). Screenshots go to docs/portals/screenshots.
const shot = (name: string) => path.join(__dirname, '..', '..', 'docs', 'portals', 'screenshots', `${name}.png`);
const tomorrowLocal = () => new Date(Date.now() + 5.5 * 3600_000 + 86400_000).toISOString().slice(0, 16);

test.describe('Driver portal (phone)', () => {
  test.use({ allowedConsole: /status of 404/ });
  test('driver signs in to their own app, sees only their trip and runs it step by step', async ({ page, request }) => {
    const { trip, driver } = await portalTrip(request);
    await loginUi(page, { email: driver.email, password: 'Welcome123' });
    await expect(page).toHaveURL(/\/driver$/);
    await expect(page.getByTestId('portal-user')).toContainText('Kaveri Roadlines');
    // A dedicated app: no workspace menu, no money.
    const nav = page.getByRole('navigation', { name: 'Main' }).last();
    for (const item of ['Home', 'My trips', 'Trip history', 'Notifications', 'Profile']) await expect(nav.getByRole('link', { name: item })).toBeVisible();
    await expect(page.getByText('Approvals')).toHaveCount(0);
    await expect(page.getByText('₹')).toHaveCount(0);
    await expect(page.getByText(trip.number).first()).toBeVisible();
    await page.screenshot({ path: shot('driver-home') });

    await page.goto(`/driver/trips/${trip.id}`);
    await expect(page.getByTestId('next-step')).toContainText("I've arrived at pickup");
    await expect(page.getByText('FreshMart Retail Pvt Ltd').first()).toBeVisible();
    await expect(page.getByText('₹')).toHaveCount(0);
    await page.screenshot({ path: shot('driver-trip'), fullPage: true });

    for (const b of ["I've arrived at pickup", 'Loading started', 'Loading completed']) {
      await page.getByRole('button', { name: b }).click();
      await expect(page.getByRole('button', { name: b })).toHaveCount(0);
    }
    await page.getByLabel('Expected arrival at delivery').fill(tomorrowLocal());
    await page.getByRole('button', { name: 'Start trip' }).click();
    await expect(page.getByRole('button', { name: "I've arrived at delivery" })).toBeVisible();

    // Report a delay with a photo.
    await page.getByRole('button', { name: 'Report a problem' }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('button', { name: 'Traffic delay' }).click();
    await dlg.getByLabel('Describe the problem').fill('Jam at Indapur toll');
    await dlg.locator('input[type=file]').setInputFiles({ name: 'jam.png', mimeType: 'image/png', buffer: PNG });
    await page.screenshot({ path: shot('driver-report-problem') });
    await dlg.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Jam at Indapur toll').first()).toBeVisible();

    await page.getByRole('button', { name: "I've arrived at delivery" }).click();
    await page.getByLabel('Good quantity received').fill('10');
    await page.getByRole('button', { name: 'Confirm delivery' }).click();
    await page.locator('#pod-photo').setInputFiles({ name: 'pod.png', mimeType: 'image/png', buffer: PNG });
    await page.getByRole('button', { name: 'Upload proof of delivery' }).click();
    await expect(page.getByTestId('next-step')).toContainText('All done');
    // No sideways scroll on a phone.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  });

  test('a driver opening the desk or another trip is sent back to their own app', async ({ page, request }) => {
    const { trip } = await portalTrip(request);
    await loginUi(page, PORTAL.ramesh);
    await expect(page).toHaveURL(/\/driver$/);
    await page.goto('/carrier/shipments');
    await expect(page).toHaveURL(/\/driver$/);
    await page.goto('/shipments');
    await expect(page).toHaveURL(/\/driver$/);
    await page.goto(`/driver/trips/${trip.id}`);
    await expect(page.getByText(/not assigned to you/i)).toBeVisible();
  });
});

test.describe('Consignee portal (phone)', () => {
  test.use({ allowedConsole: /status of 404/ });

  test('consignee sees the incoming shipment and confirms receipt with damage and a photo', async ({ page, request }) => {
    const { trip, driver } = await portalTrip(request);
    await driveToDrop(driver.app, trip.id);
    expect((await driver.app.post(`/driver/trips/${trip.id}/steps`, { step: 'DELIVERED', goodQty: 10 })).status()).toBe(200);

    await loginUi(page, PORTAL.freshmart);
    await expect(page).toHaveURL(/\/consignee$/);
    await expect(page.getByText('Awaiting your confirmation').first()).toBeVisible();
    await expect(page.getByText(trip.number).first()).toBeVisible();
    await expect(page.getByText('₹')).toHaveCount(0);
    await page.screenshot({ path: shot('consignee-home'), fullPage: true });

    await page.goto(`/consignee/shipments/${trip.id}`);
    await expect(page.getByTestId('shipment-status')).toBeVisible();
    await expect(page.getByText('₹')).toHaveCount(0);
    await page.screenshot({ path: shot('consignee-shipment'), fullPage: true });
    await page.getByRole('link', { name: 'Confirm receipt' }).or(page.getByRole('button', { name: 'Confirm receipt' })).first().click();
    await page.getByText('Received with damage or wrong goods').click();
    await page.getByLabel(/ damaged$/).fill('1');
    await page.getByLabel('Remarks').fill('One carton crushed at the corner');
    await page.screenshot({ path: shot('consignee-receipt-form'), fullPage: true });
    await page.getByRole('button', { name: 'Submit receipt' }).click();
    await expect(page.getByText('Received with damage or wrong goods').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit receipt' })).toHaveCount(0);

    await page.locator('input[type=file]').first().setInputFiles({ name: 'damage.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByText('damage.png')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    // The shipper sees the consignee's receipt on the shipment, apart from the driver's delivery.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
    await expect(page.getByText('One carton crushed at the corner')).toBeVisible();
  });

  test('another consignee cannot open the shipment', async ({ page, request }) => {
    const { trip } = await portalTrip(request);
    await loginUi(page, PORTAL.metro);
    await expect(page).toHaveURL(/\/consignee$/);
    await page.goto(`/consignee/shipments/${trip.id}`);
    await expect(page.getByText(/not addressed to you/i)).toBeVisible();
    await page.goto('/masters');
    await expect(page).toHaveURL(/\/consignee$/);
  });
});
