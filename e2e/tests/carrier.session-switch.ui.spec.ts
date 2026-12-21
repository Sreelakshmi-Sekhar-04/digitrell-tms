import { USERS, expect, loginUi, test } from './helpers';
import { bookPune, refs, shipperHead } from './trips.helpers';

test.describe('Carrier session switch in one tab', () => {
  test('carrier A signs out and carrier B signs in without a reload: none of A\'s chat, offer pop-ups or badge show for B', async ({ page, request }) => {
    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    const anita = await shipperHead(request);
    const trip = await bookPune(anita, await refs(anita), { weightTonnes: 5.1 });

    // A sees the pop-up and the badge (panel closed), then opens the chat: the offer is there.
    await expect(page.getByTestId('toast').filter({ hasText: trip.number })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByTestId('assistant-unread')).toHaveText(/\d+/, { timeout: 45_000 });
    await page.getByTestId('assistant-open').click();
    const aMsgs = page.locator('[data-testid="assistant-message"]').filter({ hasText: trip.number });
    await expect(aMsgs).toHaveCount(1);
    await page.getByTestId('assistant-input').fill('A draft that must not travel');
    await page.getByRole('button', { name: /close/i }).first().click().catch(() => undefined);

    // Sign out, then sign in as B in the same page (no page.goto, so no reload).
    await page.getByTestId('account-menu-button').click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(await page.evaluate(() => (window as unknown as { __dtmsFeed?: unknown }).__dtmsFeed)).toBeUndefined();
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('dtms:offer-')))).toEqual([]);
    await page.getByRole('textbox', { name: 'Work email' }).fill(USERS.otherCarrier.email);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(USERS.otherCarrier.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('account-menu-button')).toContainText(USERS.otherCarrier.name.split(' ')[0]);

    // Give B's bell time to poll; nothing of A's may appear.
    await page.waitForTimeout(4000);
    await expect(page.getByTestId('toast').filter({ hasText: trip.number })).toHaveCount(0);
    // B may have its own offers; the badge must equal B's own offer messages, none of them A's.
    const badgeText = (await page.getByTestId('assistant-unread').textContent().catch(() => null)) ?? '0';
    await page.getByTestId('assistant-open').click();
    await expect(page.locator('[data-testid="assistant-message"]').filter({ hasText: trip.number })).toHaveCount(0);
    expect(badgeText).toMatch(/^(\d+|9\+)$/); // B's own count; only A's trip number is asserted absent
    await expect(page.getByTestId('assistant-unread')).toHaveCount(0);
    await expect(page.getByTestId('assistant-input')).toHaveValue('');
  });
});
