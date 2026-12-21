import { USERS, expect, loginUi, test } from './helpers';
import { API_URL } from '../test-env';
import { freshFleet } from './lr.helpers';

test.describe('Carrier management: driver app login', () => {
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
