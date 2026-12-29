import { pickPlace } from './booking.form.helpers';
import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { choice, expand, settled, quietNotices } from './assistant.chat.helpers';

/**
 * Book a shipment: the name across the app and the booking page's titled groups with one-tap days and times. The chat's
 * booking is covered in assistant.fast-booking.ui, assistant.typed-chat.ui and assistant.guided.fixes.ui.
 */
/** A booking page field by its label (which may end in " *" or " (optional)"). */
const pageField = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Book a shipment: naming', () => {
  test('the app says "Book a shipment" in the shortcuts, page, assistant and its first reply', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).not.toHaveURL(/\/login/); // signed in before going on
    await page.goto('/shipments');
    await expect(page.getByRole('link', { name: '+ Book a shipment' })).toBeVisible();
    await page.getByRole('link', { name: '+ Book a shipment' }).click();
    await expect(page).toHaveURL(/\/shipments\/new$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    // The Shipments menu item stays highlighted on its page.
    await expect(page.getByRole('link', { name: 'Shipments', exact: true }).first()).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('assistant-open').click();
    await expect(page.getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' })).toBeVisible();
    await expect(page.getByTestId('assistant-panel')).not.toContainText(/book a truck/i);
    await expand(page);
    await choice(page, 'Ask something else').click();
    await settled(page);
    await expect(page.getByTestId('assistant-panel')).not.toContainText(/book a truck/i);
  });
});

test.describe('Book a shipment page', () => {
  test('titled groups, one-tap day and time, same rules, and the booking is saved', async ({ page, request }) => {
    await loginUi(page, USERS.demoHead, '/shipments/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Book a shipment' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear' }).click();
    // The method is asked first; the other groups follow it.
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?']);
    await expect(page.getByRole('button', { name: 'Review and confirm' })).toHaveCount(0);
    await page.getByRole('radio', { name: /^Broadcast/ }).check();
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?', 'Route']);

    await pickPlace(page, 'Pickup', 'Sriperumbudur Plant, Chennai');
    await pickPlace(page, 'Delivery', 'Kompally DC, Hyderabad');
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?', 'Route', 'Truck type']);
    await page.locator('[data-testid="truck-suggestion"][data-truck="32ft SXL"]').click();
    await page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' }).click();
    await expect(page.getByTestId('booking-day-pick').filter({ hasText: 'Tomorrow' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('booking-time-pick').filter({ hasText: '09:00' }).click();
    const reporting = await pageField(page, 'Reporting time').inputValue();
    expect(reporting).toMatch(/T09:00$/);
    expect(reporting.slice(0, 10)).toBe(await pageField(page, 'Pickup date').inputValue());
    await pageField(page, 'Total weight (declared)').fill('12');
    await pageField(page, 'Material name').fill('Wheat atta');
    await pageField(page, 'Qty').fill('150');
    await page.getByLabel(/^Unit/).first().selectOption('Bags');
    await expect(page.getByTestId('booking-group').locator('h2')).toHaveText(['How would you like to book your shipment?', 'Route', 'Truck type', 'Shipment details and carriers']);
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByText('Check the details. Nothing is sent until you confirm.')).toBeVisible();
    await page.getByRole('button', { name: /^Confirm/ }).first().click();
    await expect(page).toHaveURL(/\/shipments\/(?!new$)[a-z0-9]+$/);
    const id = page.url().split('/').pop()!;
    const api = await asUser(request, USERS.demoHead);
    const { trip } = (await (await api.get(`/trips/${id}`)).json()) as { trip: { truckType: string; weightTonnes: number; reportingAt: string } };
    expect(trip.truckType).toBe('32ft SXL');
    expect(trip.weightTonnes).toBe(12);
  });
});
