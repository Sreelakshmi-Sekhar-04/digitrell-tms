import path from 'path';
import type { Page } from '@playwright/test';
import { USERS, expect, loginUi } from './helpers';
import { reportAt } from './trips.helpers';

/** A form field by its label (the asterisk or "(optional)" the design adds is ignored). */
export const field = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));

export const SHOTS = path.join(__dirname, '..', '..', 'docs', 'shipper', 'screenshots', 'booking-truck-first');
/** Whole page in one image: the viewport is made as tall as the page first, so the sticky header and sidebar do not repeat mid-image. */
export async function shot(page: Page, name: string) {
  const size = page.viewportSize()!;
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: size.width, height: Math.max(size.height, h) });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOTS, name) });
  await page.setViewportSize(size);
}

/** Opens the booking page with an empty form. */
export async function openBooking(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  await loginUi(page, user, '/shipments/new');
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.getByRole('heading', { name: 'How would you like to book your shipment?' })).toBeVisible();
}

export const chooseMethod = (page: Page, mode: 'Contract' | 'Broadcast') => page.getByRole('radio', { name: new RegExp(`^${mode}`) }).check();

export async function chooseRoute(page: Page, pickup: string, drop: string) {
  await pickPlace(page, 'Pickup', pickup);
  await pickPlace(page, 'Delivery', drop);
}

/** Pickup and Delivery are searchable comboboxes: open the field, then take the option by its exact name. */
export async function pickPlace(page: Page, label: 'Pickup' | 'Delivery', option: string) {
  await field(page, label).click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await expect(field(page, label)).toHaveValue(option);
}

/** Step 3: a suggested truck type, e.g. "32ft MXL". */
export const truckSuggestion = (page: Page, name: string) => page.locator(`[data-testid="truck-suggestion"][data-truck="${name}"]`);
export const pickTruck = (page: Page, name = '32ft MXL') => truckSuggestion(page, name).click();
/** The truck types suggested on screen, in order. */
export const suggestedTrucks = (page: Page) => page.getByTestId('truck-suggestion').evaluateAll((els) => els.map((e) => e.getAttribute('data-truck') ?? ''));

/** Weight, reporting time and one cargo line (step 4). The pickup date is already tomorrow. */
export async function fillDetails(page: Page, weight = '14') {
  await field(page, 'Total weight (declared)').fill(weight);
  await field(page, 'Reporting time').fill(reportAt());
  await field(page, 'Material name').fill('Biscuits (packed cartons)');
  await field(page, 'Qty').fill('10');
  await page.getByLabel(/^Unit/).first().selectOption('Cartons');
}

/** The carriers listed in step 4 (Contract) and one of them by name. */
export const carrierRows = (page: Page) => page.getByTestId('finalize-carrier');
export const carrierRow = (page: Page, name: string) => carrierRows(page).filter({ hasText: name });
/** Chooses the one carrier in step 4: Contract lists only carriers with a rate for the route, truck and date. */
export async function tickContract(page: Page, carrier: string) {
  await carrierRow(page, carrier).getByRole('radio').check();
}

/** Method, route, truck and all details for Chennai → Bengaluru, 32ft MXL. Contract ticks the given carriers. */
export async function fillChennaiBooking(page: Page, mode: 'Contract' | 'Broadcast', contracts: string[] = []) {
  await openBooking(page);
  await chooseMethod(page, mode);
  await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
  await pickTruck(page);
  await fillDetails(page);
  for (const c of contracts) await tickContract(page, c);
}
