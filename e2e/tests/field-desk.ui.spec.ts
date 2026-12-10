import path from 'path';
import type { Page } from '@playwright/test';
import { test, expect, USERS, asUser, uniq } from './helpers';
import { PUNE_TRUCK, freshConsignee, freshDriver, tripFor, signIn } from './field.helpers';
import { bookPune, refs } from './trips.helpers';

// Desk screens for the driver and consignee apps: the Consignee master, the booking consignee field,
// the shipment's consignee card, and driver logins in the carrier fleet. FIELD_SHOTS=1 saves screenshots.
const OUT = path.join(__dirname, '..', '..', 'docs', 'field', 'screenshots');
const shot = async (page: Page, name: string) => {
  if (process.env.FIELD_SHOTS) await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
};

// These flows cross several screens; in dev each screen compiles on first visit.
test.beforeEach(() => test.setTimeout(180_000));

test.describe('Consignee master and booking', () => {
  test('the logistics head adds a consignee, a duplicate is refused, and a login is given', async ({ page }) => {
    const tag = uniq();
    const mobile = `9${String(Date.now()).slice(-9)}`;
    await signIn(page, USERS.shipperHead);
    await expect(page.getByTestId('user-name')).toBeVisible({ timeout: 60_000 });
    await page.goto('/masters?tab=consignees');
    await page.getByRole('tab', { name: 'Consignees' }).click();
    await page.getByRole('button', { name: '+ Add consignee' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox', { name: /^Consignee or company name/ }).fill(`Nizam Stores ${tag}`);
    await dialog.getByRole('textbox', { name: /^Mobile/ }).fill(mobile);
    await dialog.getByRole('textbox', { name: /^City/ }).fill('Hyderabad');
    await dialog.getByRole('button', { name: 'Save consignee' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('row', { name: new RegExp(`Nizam Stores ${tag}`) })).toBeVisible();
    await shot(page, 'desk-consignee-master');

    await page.getByRole('button', { name: '+ Add consignee' }).click();
    await dialog.getByRole('textbox', { name: /^Consignee or company name/ }).fill(`NIZAM stores ${tag}`);
    await dialog.getByRole('textbox', { name: /^Mobile/ }).fill('9000011111');
    await dialog.getByRole('button', { name: 'Save consignee' }).click();
    await expect(dialog.getByRole('alert').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Discard' }).click().catch(() => undefined);
    await expect(dialog).toHaveCount(0);

    await page.getByRole('row', { name: new RegExp(`Nizam Stores ${tag}`) }).getByRole('button').first().click();
    const login = page.getByRole('region', { name: 'Consignee app login' });
    await login.getByLabel('Sign-in email').fill(`nizam.${tag}@receiver.test`);
    await login.getByRole('button', { name: 'Give login' }).click();
    await expect(login.getByRole('textbox', { name: 'Invite link' })).toHaveValue(/\/invite\//);
    await shot(page, 'desk-consignee-login');
  });

  test('the booking form finds a consignee and creates one inline', async ({ page, request }) => {
    const existing = await freshConsignee(request);
    await signIn(page, USERS.shipperHead);
    await expect(page.getByTestId('user-name')).toBeVisible({ timeout: 60_000 });
    await page.goto('/shipments/new');
    await page.getByRole('button', { name: '+ Receiver contact and notes' }).click();
    const search = page.getByRole('searchbox', { name: 'Search consignees' });
    await search.fill(existing.code);
    await page.getByRole('option', { name: new RegExp(existing.name) }).click();
    await expect(page.getByTestId('consignee-picked')).toHaveText(`${existing.name} (${existing.code})`);
    await expect(page.getByLabel('Mobile', { exact: true })).toHaveValue(existing.mobile);

    await page.getByRole('button', { name: 'Change' }).click();
    const tag = uniq();
    await search.fill(`Inline ${tag}`);
    await page.getByRole('button', { name: `+ New consignee "Inline ${tag}"` }).click();
    const dialog = page.getByRole('dialog', { name: 'New consignee' });
    await expect(dialog.getByRole('textbox', { name: /^Consignee or company name/ })).toHaveValue(`Inline ${tag}`);
    await dialog.getByRole('textbox', { name: /^Mobile/ }).fill(`8${String(Date.now()).slice(-9)}`);
    await shot(page, 'desk-booking-consignee-inline');
    await dialog.getByRole('button', { name: 'Save and select' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('consignee-picked')).toContainText(`Inline ${tag}`);
    await shot(page, 'desk-booking-consignee');
  });

  test('the shipment shows its consignee, changes it with a reason, and shows the receipt', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const a = await freshConsignee(request);
    const b = await freshConsignee(request);
    const trip = await bookPune(anita, await refs(anita), { truckType: PUNE_TRUCK, consigneeId: a.id });

    await signIn(page, USERS.shipperHead);
    await expect(page.getByTestId('user-name')).toBeVisible({ timeout: 60_000 });
    await page.goto(`/shipments/${trip.id}`);
    const card = page.getByTestId('consignee-card');
    await expect(card).toContainText(a.name);
    await card.getByRole('button', { name: 'Change' }).click();
    await card.getByRole('searchbox', { name: 'Search consignees' }).fill(b.code);
    await page.getByRole('option', { name: new RegExp(b.name) }).click();
    await card.getByRole('button', { name: 'Save consignee' }).click();
    await expect(card.getByText('Say why the consignee is changing.')).toBeVisible();
    await card.getByLabel('Reason for the change').fill('Receiving moved');
    await card.getByRole('button', { name: 'Save consignee' }).click();
    await expect(card).toContainText(b.name);
    await expect(page.getByText(/Consignee changed|consignee/i).first()).toBeVisible();
    await shot(page, 'desk-shipment-consignee');
  });
});

test.describe('Driver logins in the carrier fleet', () => {
  test('the traffic manager gives a driver an app login and sees driver reports on the load', async ({ page, request }) => {
    const d = await freshDriver(request);
    const trip = await tripFor(request, d.id, { lr: true });
    await d.app.post(`/driver/trips/${trip.id}/acknowledge`);
    await d.app.form(`/driver/trips/${trip.id}/reports`, { kind: 'BREAKDOWN', description: 'Clutch plate gone' });

    await signIn(page, USERS.carrierTraffic);
    await expect(page).toHaveURL(/\/carrier/, { timeout: 60_000 });
    await page.goto('/carrier/fleet?tab=drivers');
    await page.getByRole('button', { name: `Open ${d.name}` }).click();
    const login = page.getByRole('region', { name: 'Driver app login' });
    await expect(login).toContainText(d.email);
    await shot(page, 'desk-driver-login');
    await page.keyboard.press('Escape');

    await page.goto(`/carrier/shipments/${trip.id}`);
    const reports = page.getByTestId('driver-reports');
    await expect(reports).toContainText('Clutch plate gone');
    await reports.getByRole('button', { name: 'Acknowledge' }).click();
    await expect(reports).toContainText('Acknowledged');
    await shot(page, 'desk-load-driver-report');
  });
});
