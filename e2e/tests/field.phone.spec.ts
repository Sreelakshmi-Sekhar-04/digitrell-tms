import path from 'path';
import type { Page } from '@playwright/test';
import { test, expect } from './helpers';
import { FIELD_PASSWORD, driveToDelivery, freshConsignee, freshDriver, tripFor, signIn } from './field.helpers';

// Driver and consignee apps on a phone. Set FIELD_SHOTS=1 to also save screenshots to docs/field/screenshots.
const OUT = path.join(__dirname, '..', '..', 'docs', 'field', 'screenshots');
const shot = async (page: Page, name: string) => {
  if (process.env.FIELD_SHOTS) await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
};

// These flows cross several screens; in dev each screen compiles on first visit.
test.beforeEach(() => test.setTimeout(180_000));

test.describe('Driver app on a phone', () => {
  test('a driver signs in, sees the trip, runs the steps and reports a problem', async ({ page, request }) => {
    const d = await freshDriver(request);
    const trip = await tripFor(request, d.id, { lr: true });

    await signIn(page, { email: d.email, password: FIELD_PASSWORD });
    await expect(page).toHaveURL(/\/driver$/, { timeout: 60_000 }); // first visit compiles the route in dev
    const menu = page.getByRole('navigation', { name: 'Driver menu' });
    await expect(menu.getByRole('link')).toHaveText(['Home', 'My trips', 'Trip history', 'Notifications', 'Profile']);
    // No desk menu, no money anywhere.
    await expect(page.getByText(/₹/)).toHaveCount(0);
    await expect(page.getByText(trip.number)).toBeVisible();
    await shot(page, 'driver-home');

    await page.getByText(trip.number).first().click();
    await expect(page.getByRole('heading', { name: trip.number, level: 1 })).toBeVisible();
    const next = page.getByRole('region', { name: 'Next step' }).or(page.locator('[aria-label="Next step"]'));
    await expect(next.getByRole('heading')).toHaveText('Next: Acknowledge the trip');
    await shot(page, 'driver-trip');
    await next.getByRole('button', { name: 'Acknowledge trip' }).click();
    for (const step of ['Arrived at pickup', 'Loading started', 'Loading completed']) {
      await expect(next.getByRole('heading')).toHaveText(`Next: ${step}`);
      await next.getByRole('button', { name: step }).click();
    }
    await expect(next.getByRole('button', { name: 'Depart: start the trip' })).toBeVisible();
    await shot(page, 'driver-depart');

    await page.getByRole('button', { name: 'Report a problem' }).click();
    const form = page.getByRole('form', { name: 'Report a problem' });
    await form.getByLabel('What happened').selectOption({ label: 'Delay' });
    await form.getByLabel('Describe it').fill('Waiting for the gate pass');
    await form.getByLabel('Where').fill('Chakan gate 2');
    await shot(page, 'driver-report');
    await form.getByRole('button', { name: 'Send report' }).click();
    await expect(page.locator('[aria-label="Your reports"]')).toContainText('Waiting for the gate pass');
    await expect(page.getByText(/₹/)).toHaveCount(0);

    await page.getByRole('navigation', { name: 'Driver menu' }).getByRole('link', { name: 'Profile' }).click();
    await expect(page.getByRole('heading', { name: d.name })).toBeVisible();
  });

  test('a driver cannot open the desk screens', async ({ page, request }) => {
    test.setTimeout(240_000); // each desk route compiles on first visit in dev
    const d = await freshDriver(request);
    await signIn(page, { email: d.email, password: FIELD_PASSWORD });
    await expect(page).toHaveURL(/\/driver$/, { timeout: 60_000 }); // first visit compiles the route in dev
    for (const url of ['/', '/carrier', '/masters', '/consignee']) {
      await page.goto(url);
      await expect(page).toHaveURL(/\/driver$/, { timeout: 60_000 }); // first visit compiles the route in dev
    }
  });
});

test.describe('Consignee app on a phone', () => {
  test('a consignee marks ready, then confirms receipt with a shortage', async ({ page, request }) => {
    const c = await freshConsignee(request, { login: true });
    const d = await freshDriver(request);
    const trip = await tripFor(request, d.id, { consigneeId: c.id, lr: true });

    await signIn(page, { email: c.email!, password: FIELD_PASSWORD });
    await expect(page).toHaveURL(/\/consignee$/, { timeout: 60_000 });
    const menu = page.getByRole('navigation', { name: 'Consignee menu' });
    await expect(menu.getByRole('link')).toHaveText(['Home', 'Incoming', 'Delivery history', 'Notifications', 'Profile']);
    await shot(page, 'consignee-home');

    await menu.getByRole('link', { name: 'Incoming' }).click();
    await page.getByText(trip.number).first().click();
    await expect(page.getByRole('heading', { name: trip.number, level: 1 })).toBeVisible();
    await expect(page.getByText('You can confirm once the truck has arrived.')).toHaveCount(0);
    await page.getByLabel('Note for the driver').fill('Dock 3');
    await page.getByRole('button', { name: 'Ready to receive' }).click();
    await expect(page.getByText(/^Marked ready \d/)).toBeVisible();
    await expect(page.getByText(/₹/)).toHaveCount(0);
    await shot(page, 'consignee-shipment');

    await driveToDelivery(d.app, trip.id);
    await page.reload();
    const form = page.getByRole('form', { name: 'Confirm receipt' });
    await form.getByRole('textbox', { name: 'Quantity received' }).fill('9');
    await form.getByRole('textbox', { name: 'Short' }).fill('1');
    await form.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(form.getByText('Describe the shortage or damage.')).toBeVisible();
    await form.getByRole('textbox', { name: 'Remarks' }).fill('One carton short');
    await shot(page, 'consignee-confirm');
    await form.getByRole('button', { name: 'Confirm receipt' }).click();
    await expect(page.getByText(/You accepted this delivery/)).toBeVisible();
    await shot(page, 'consignee-confirmed');

    await menu.getByRole('link', { name: 'Delivery history' }).click();
    await expect(page.getByText(trip.number)).toBeVisible();
  });
});
