import path from 'path';
import type { Page } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, bookPuneMode, refs, setPolicy, shipperHead } from './trips.helpers';
import { assignedTrip, deliveredByCarrier, deliveryLinkToken, loadedTrip, readyTrip, freshFleet } from './lr.helpers';

/**
 * Every screen of the web app, for the before/after comparison of the UI modernization
 * (docs/design/modernization). SHOTS_DIR chooses the folder:
 *   SHOTS_DIR=/tmp/after npx playwright test --project=capture redesign.capture.ts
 */
const OUT = process.env.SHOTS_DIR ?? path.join(__dirname, '..', '..', 'docs', 'design', 'modernization', 'after');

test.use({ allowedConsole: /./, deviceScaleFactor: 2 });

/** `full` takes the whole page; otherwise the first screen, as a user sees it. */
async function shot(page: Page, name: string, url?: string, full = false) {
  if (url) await page.goto(url);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  if (full) {
    const size = page.viewportSize()!;
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: size.width, height: Math.min(Math.max(size.height, h), 2600) });
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, `${name}.png`) });
    await page.setViewportSize(size);
  } else await page.screenshot({ path: path.join(OUT, `${name}.png`) });
}
const PHONE = { width: 390, height: 844 };

test('shipper screens', async ({ page }) => {
  test.setTimeout(400_000);
  await shot(page, 's00-login', '/login');
  await loginUi(page, USERS.demoHead);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Lakshmi');
  await shot(page, 's01-home');
  await shot(page, 's02-shipments', '/shipments?days=all');
  await shot(page, 's03-approvals', '/approvals');
  for (const t of ['carriers', 'rate-cards', 'capacity', 'lanes', 'addresses', 'users']) await shot(page, `s04-master-${t}`, `/masters?tab=${t}`);
  await page.getByRole('button', { name: '+ Add user' }).click();
  await shot(page, 's05-drawer');
  await shot(page, 's06-reports', '/reports', true);
  await shot(page, 's07-activity', '/reports/activity');
  await shot(page, 's08-policies', '/policies', true);
  await shot(page, 's09-messages', '/profile/messages');
  await shot(page, 's10-insights', '/ai-insights');
  await shot(page, 's11-new-booking-empty', '/shipments/new');
  await page.goto('/shipments/new?repeat=last');
  await page.getByRole('radio', { name: /^Contract/ }).check();
  await page.waitForTimeout(1500);
  await shot(page, 's12-new-booking-filled', undefined, true);
  // One detail page per stage of the demo company's shipments.
  const seen = new Set<string>();
  await page.goto('/shipments?days=all');
  await expect(page.getByRole('table', { name: 'Shipments' })).toBeVisible();
  const links = await page.getByRole('table', { name: 'Shipments' }).locator('tbody tr').evaluateAll((rows) =>
    rows.map((r) => ({ href: r.querySelector('a')!.getAttribute('href')!, text: r.textContent ?? '' })));
  for (const l of links) {
    const stage = ['Quotes requested', 'Quotes received', 'Awarded', 'Ready for pickup', 'In transit', 'On hold', 'Delivered', 'POD received', 'Invoiced', 'Closed', 'Cancelled'].find((s) => l.text.includes(s));
    if (!stage || seen.has(stage)) continue;
    seen.add(stage);
    await shot(page, `s20-detail-${stage.toLowerCase().replace(/ /g, '-')}`, l.href, true);
  }
  await page.goto('/');
  await page.getByTestId('assistant-open').click();
  await page.waitForTimeout(800);
  await shot(page, 's30-assistant');
  await page.getByRole('radio', { name: 'By shipment' }).or(page.getByRole('button', { name: 'By shipment' })).or(page.getByRole('tab', { name: 'By shipment' })).first().click();
  await shot(page, 's31-assistant-shipments');
  await page.getByRole('button', { name: 'Close assistant' }).click();
  await page.setViewportSize(PHONE);
  for (const [n, u] of [['home', '/'], ['shipments', '/shipments?days=all'], ['approvals', '/approvals'], ['new-booking', '/shipments/new'], ['masters', '/masters'], ['reports', '/reports']] as const) await shot(page, `p-s-${n}`, u);
  await shot(page, 'p-s-detail', links[0].href);
});

test('carrier screens', async ({ page, request }) => {
  test.setTimeout(400_000);
  const anita = await shipperHead(request);
  const r = await refs(anita);
  await setPolicy(anita);
  const offer = await bookPuneMode(anita, r, 'CONTRACT', { carrierIds: [r.kaveri] });
  const won = await awardedTrip(request, anita, r, { pune: true });
  const assigned = await assignedTrip(request, anita, r);
  const ready = await readyTrip(request, anita, r);
  const road = await loadedTrip(request, anita, r);
  const delivered = await deliveredByCarrier(request, anita, r);
  await loginUi(page, USERS.carrier);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Vijay');
  await shot(page, 'c01-home');
  await shot(page, 'c02-shipments', '/carrier/shipments');
  await shot(page, 'c03-approvals', '/carrier/approvals');
  await page.goto('/carrier/fleet');
  const tabs = page.getByRole('tablist').first().getByRole('tab');
  await expect(tabs.first()).toBeVisible();
  for (let i = 0; i < (await tabs.count()); i++) {
    await tabs.nth(i).click();
    await shot(page, `c04-fleet-${i + 1}`);
  }
  await shot(page, 'c05-availability', '/carrier/fleet/availability');
  await shot(page, 'c06-policies', '/carrier/policies', true);
  await shot(page, 'c07-reports', '/carrier/reports');
  await shot(page, 'c08-activity', '/carrier/reports/activity');
  for (const [n, t] of [['offer', offer], ['won', won], ['assigned', assigned], ['ready', ready], ['road', road], ['delivered', delivered]] as const)
    await shot(page, `c10-detail-${n}`, `/carrier/shipments/${t.id}`, true);
  await page.setViewportSize(PHONE);
  for (const [n, u] of [['home', '/carrier'], ['shipments', '/carrier/shipments'], ['fleet', '/carrier/fleet'], ['detail', `/carrier/shipments/${road.id}`]] as const) await shot(page, `p-c-${n}`, u);
  // A truck at the drop, so the consignee has a live link.
  const atDrop = await loadedTrip(request, anita, r);
  await (await asUser(request, USERS.carrierTraffic)).post(`/carrier/loads/${atDrop.id}/events`, { type: 'REACHED_DROP' });
  await shot(page, 'p-consignee-deliver', `/deliver/${await deliveryLinkToken(request, atDrop.id)}`);
  await shot(page, 'p-driver-login', '/driver/login');

  // The driver app: a fresh driver with an assigned trip, signed in through the invite link.
  const vijay = await asUser(request, USERS.carrier);
  const trip = await awardedTrip(request, anita, r, { pune: true });
  const f = await freshFleet(request);
  const inv = await (await vijay.post(`/carrier/drivers/${f.driver.id}/invite`)).json();
  const password = 'Driver@1234';
  await request.post(`${API_URL}/invites/${String(inv.invitePath).split('/').pop()}`, { data: { password } });
  await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: f.truck.id, driverId: f.driver.id });
  await page.context().clearCookies();
  await page.evaluate(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
  await page.goto('/driver/login');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(inv.phone);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('driver-trip').first()).toBeVisible();
  await shot(page, 'd1-trips', undefined, true);
  await shot(page, 'd2-trip', `/driver/trips/${trip.id}`, true);
  for (const n of ['earnings', 'expenses', 'leave', 'profile']) await shot(page, `d3-${n}`, `/driver/${n}`, true);
});

test('staff console', async ({ page }) => {
  test.setTimeout(200_000);
  await shot(page, 'x00-admin-login', '/admin/login');
  await page.getByRole('textbox', { name: 'DigitRell email' }).fill('admin@digitrell.test');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Platform@1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByTestId('admin-staff-name')).toBeVisible();
  for (const n of ['accounts', 'accounts/new', 'people', 'masters', 'audit', 'health', 'staff']) await shot(page, `x01-admin-${n.replace('/', '-')}`, `/admin/${n}`);
  await page.goto('/admin/accounts');
  await page.getByTestId('account-row').first().getByRole('link').first().click();
  await expect(page).toHaveURL(/\/admin\/accounts\/(?!new)/);
  await shot(page, 'x02-admin-account');
  await page.setViewportSize(PHONE);
  await shot(page, 'p-x-accounts', '/admin/accounts');
});
