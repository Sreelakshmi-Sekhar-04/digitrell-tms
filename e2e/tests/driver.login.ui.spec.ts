import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { API_URL } from '../test-env';
import { freshFleet } from './lr.helpers';

test.describe('Carrier management: driver app login', () => {
  test('saving a new driver shows the sign-in mobile and the one-time link until Done', async ({ page }) => {
    const digits = `92${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const name = `New Login ${uniq()}`;
    await loginUi(page, USERS.carrierTraffic, '/carrier/fleet?tab=drivers');
    await expect(page.getByRole('heading', { level: 1, name: 'Carrier management' })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: /add driver/i }).first().click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel(/^Name/).fill(name);
    await drawer.getByLabel(/^Mobile/).fill(digits);
    await drawer.getByLabel(/^Licence number/).fill(`TN09201${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`);
    await drawer.getByLabel(/^Vehicle class/).selectOption('HGV');
    await drawer.getByLabel(/^Licence valid to/).fill('2030-01-01');
    await drawer.getByRole('button', { name: 'Save driver' }).click();
    const added = page.getByRole('dialog', { name: 'Driver added' });
    await expect(added).toContainText(`${digits.slice(0, 5)} ${digits.slice(5)}`);
    await expect(added).toContainText('works once and expires in 7 days');
    await expect(added.getByTestId('driver-invite-link')).toHaveValue(/\/invite\//);
    await expect(added.getByRole('button', { name: 'Copy link' })).toBeVisible();
    await added.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: `Open ${name}` }).click();
    await expect(page.getByTestId('driver-login-state')).toContainText(/invite/i);
  });

  test('correcting the mobile says the old link stopped and offers a new one', async ({ page, request }) => {
    const f = await freshFleet(request);
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/drivers/${f.driver.id}/invite`)).status()).toBe(201);
    await loginUi(page, USERS.carrierTraffic, '/carrier/fleet?tab=drivers');
    await expect(page.getByRole('heading', { level: 1, name: 'Carrier management' })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: `Open ${f.driver.name}` }).click();
    const digits = `91${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    await page.getByRole('dialog').getByLabel(/^Mobile/).fill(digits);
    await page.getByRole('button', { name: 'Save changes' }).click();
    const saved = page.getByRole('dialog', { name: 'Driver saved' });
    await expect(saved).toContainText('The old app link no longer works.');
    await saved.getByTestId('driver-invite-again').click();
    await expect(saved.getByTestId('driver-invite-link')).toHaveValue(/\/invite\//);
    await expect(saved).toContainText(`${digits.slice(0, 5)} ${digits.slice(5)}`);
    await saved.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('invite shows a link with Copy; once the driver set a password the action is Reset behind a confirm (phone width)', async ({ page, request }) => {
    const f = await freshFleet(request);
    await page.setViewportSize({ width: 390, height: 844 });
    await loginUi(page, USERS.carrierTraffic, '/carrier/fleet?tab=drivers');
    await expect(page.getByRole('heading', { level: 1, name: 'Carrier management' })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: `Open ${f.driver.name}` }).click();
    await page.getByTestId('driver-invite-btn').click();
    const link = page.getByTestId('driver-invite-link');
    await expect(link).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
    const url = await link.inputValue();
    expect(url).toContain('/invite/');
    // The driver uses the link; the same driver now offers Reset, behind a confirm.
    const acc = await request.post(`${API_URL}/invites/${url.split('/').pop()}`, { data: { password: 'Driver@1234' } });
    expect(acc.status()).toBe(200);
    await page.reload();
    await page.getByRole('button', { name: `Open ${f.driver.name}` }).click();
    await expect(page.getByTestId('driver-login-state')).toContainText('App active');
    await expect(page.getByTestId('driver-invite-btn')).toHaveCount(0);
    await page.getByTestId('driver-reset-btn').click();
    await expect(page.getByRole('dialog', { name: 'Reset driver password?' })).toContainText('signed out everywhere');
    await page.getByRole('button', { name: 'Keep password' }).click();
    await expect(page.getByRole('dialog', { name: 'Reset driver password?' })).toHaveCount(0);
    await page.getByTestId('driver-reset-btn').click();
    await page.getByTestId('driver-reset-confirm').click();
    await expect(page.getByTestId('driver-invite-link')).toBeVisible();
  });
});
