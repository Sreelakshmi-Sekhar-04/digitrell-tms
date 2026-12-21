import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { book, carrierAccepts, refs } from './trips.helpers';

/**
 * A page refresh keeps the same chat: the messages, the booking's answers and the past-trip cards, the open question
 * and a waiting card. Only New chat (or another user signing in) starts a new one.
 */
const PICKUP = 'Ambattur DC, Chennai';
const DROP = 'Hosur Plant, Bengaluru';

const panel = (page: Page) => page.getByTestId('assistant-panel');
const messages = (page: Page) => page.getByTestId('assistant-message');
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const cards = (page: Page) => page.getByTestId('assistant-action-card');

async function openChat(page: Page, user = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
}
async function choose(page: Page, label: string) {
  const reply = lastReply(page);
  await expect(reply.getByTestId('assistant-chip').first()).toBeVisible();
  const direct = reply.locator(`[data-testid="assistant-chip"][data-value="${label}"]`);
  if (await direct.count()) return direct.click();
  await reply.getByTestId('assistant-more').click();
  await lastReply(page).locator(`[data-testid="assistant-list-option"][data-value="${label}"]`).click();
}
/** Book a shipment, then pickup and drop: the past trips of the route and the material question are on screen. */
async function halfBooking(page: Page) {
  await lastReply(page).getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ }).click();
  await expect(lastReply(page)).toContainText('Pickup from?');
  await choose(page, PICKUP);
  await expect(lastReply(page)).toContainText('Drop to?');
  await choose(page, DROP);
  await expect(lastReply(page)).toContainText('Your past trips on this route');
}
async function pastTrip(request: import('@playwright/test').APIRequestContext) {
  const anita = await asUser(request, USERS.shipperHead);
  const r = await refs(anita);
  const trip = await book(anita, r, {
    sourcingMode: 'CONTRACT',
    carrierIds: [r.kaveri],
    materials: [{ name: `Rice bran oil ${uniq()}`, packageQty: 20, packageUnit: 'Drums' }],
    weightTonnes: 16,
  });
  expect((await carrierAccepts(request, trip.number, r.kaveri)).status()).toBe(200);
  return trip;
}
const reload = async (page: Page) => {
  await page.waitForTimeout(400);
  await page.reload();
};

test.describe('Assistant chat survives a page refresh', () => {
  test('refresh in the middle of a booking keeps the messages, answers and trip cards; carrying on reaches the card', async ({ page, request }) => {
    const trip = await pastTrip(request);
    await openChat(page);
    await halfBooking(page);
    const before = await messages(page).count();
    const userTexts = await page.locator('[data-testid="assistant-message"][data-role="user"]').allTextContents();
    await reload(page);
    // The panel is open again with the same conversation: no second greeting, no new chat.
    await expect(panel(page)).toBeVisible();
    await expect(messages(page)).toHaveCount(before);
    await expect(page.locator('[data-testid="assistant-message"][data-role="user"]')).toHaveText(userTexts);
    await expect(page.getByText('Welcome back')).toHaveCount(1);
    await expect(lastReply(page)).toContainText('Your past trips on this route');
    // The restored question has no typing box under it (typing is the composer's job).
    await expect(lastReply(page).locator('input, select, textarea')).toHaveCount(0);
    await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: trip.number })).toBeVisible();
    // The open question still works: a trip card goes straight to the card.
    await lastReply(page).getByTestId('assistant-chip').filter({ hasText: trip.number }).click();
    await expect(cards(page).last()).toBeVisible();
    await expect(cards(page).last().locator('[data-testid="assistant-action-line"][data-label="Weight"]')).toContainText('16 t');
  });

  test('refresh with a waiting card keeps one card, and Confirm books it once', async ({ page, request }) => {
    const trip = await pastTrip(request);
    await openChat(page);
    await halfBooking(page);
    await lastReply(page).getByTestId('assistant-chip').filter({ hasText: trip.number }).click();
    await expect(cards(page)).toHaveCount(1);
    await reload(page);
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page).last()).toHaveAttribute('data-status', 'PENDING');
    await cards(page).last().getByTestId('assistant-action-confirm').click();
    await expect(cards(page).last()).toHaveAttribute('data-status', 'CONFIRMED');
    const number = /SH-\d+/.exec((await cards(page).last().getByTestId('assistant-action-result').textContent()) ?? '')![0];
    // A refresh after Confirm shows the booked card, not a second one, and does not book again.
    await reload(page);
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page).last()).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(cards(page).last().getByTestId('assistant-action-result')).toContainText(number);
  });

  test('New chat, then refresh: it stays new', async ({ page, request }) => {
    await pastTrip(request);
    await openChat(page);
    await halfBooking(page);
    await page.getByTestId('assistant-new-chat').click();
    await expect(messages(page)).toHaveCount(1);
    await reload(page);
    await expect(panel(page)).toBeVisible();
    await expect(messages(page)).toHaveCount(1);
    await expect(page.getByText('Welcome back')).toHaveCount(1);
    await expect(panel(page)).not.toContainText('Your past trips on this route');
  });

  test('a corrupt snapshot does not crash: the chat starts clean', async ({ page, request }) => {
    await pastTrip(request);
    await openChat(page);
    await halfBooking(page);
    await reload(page);
    await expect(panel(page)).toBeVisible();
    // Break the saved snapshot before the page loads again: the chat starts clean with one greeting.
    await page.addInitScript(() => {
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i)!;
        if (k.startsWith('assistant.chat.')) sessionStorage.setItem(k, '{not json');
      }
    });
    await page.reload();
    await page.getByTestId('assistant-open').click();
    await expect(messages(page)).toHaveCount(1);
    await expect(page.getByText('Welcome back')).toHaveCount(1);
  });

  test('signing out and in as another user shows none of it', async ({ page, request }) => {
    await pastTrip(request);
    await openChat(page);
    await halfBooking(page);
    await page.waitForTimeout(400);
    await page.getByTestId('assistant-close').click();
    await page.getByTestId('account-menu-button').click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('assistant.chat.')))).toEqual([]);
    await loginUi(page, USERS.otherShipper);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByTestId('assistant-open').click();
    await expect(messages(page)).toHaveCount(1);
    await expect(panel(page)).not.toContainText('Your past trips on this route');
    await expect(panel(page)).not.toContainText(PICKUP);
  });
});
