import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { bookPune, otherCompanyTripNumber, refs } from './trips.helpers';
import { choices, pick, replies } from './assistant.menu.helpers';

/** Shipper chat assistant panel, run against the deterministic fake model (ASSISTANT_FAKE_MODEL=1). */
const panel = (page: Page) => page.getByTestId('assistant-panel');
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const userMessages = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');

async function openPanel(page: Page) {
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
}

async function ask(page: Page, text: string) {
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-send').click();
  await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
}

test.describe('Chat assistant panel (desktop)', () => {
  test('opens with an empty state and the main options; Other offers questions the AI answers', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await expect(page.getByTestId('assistant-panel')).toBeHidden();
    await openPanel(page);
    await expect(page.getByTestId('assistant-empty')).toBeVisible();
    // Two choices show, the other five are under More options.
    await expect(replies(page).first().getByTestId('assistant-chip')).toHaveCount(2);
    expect(await choices(page, replies(page).first())).toHaveLength(7);

    await pick(page, 'Ask something else', replies(page).first());
    await pick(page, 'waiting for my approval');
    await expect(userMessages(page).last()).toContainText('waiting for my approval');
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page)).toContainText(/approvals? waiting for you|Nothing is waiting for your approval/);
    await expect(lastReply(page)).not.toContainText('{');
    await expect(page.getByTestId('assistant-status')).toHaveCount(0); // the status line is gone once the text is final
    await expect(page.getByTestId('assistant-send')).toBeVisible();
  });

  test('a trip number in the reply is a link to that trip; following it opens the trip', async ({ page, request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const { trips } = await (await lakshmi.get('/trips')).json();
    const asked = trips[0] as { id: string; number: string };

    await loginUi(page, USERS.demoHead);
    await openPanel(page);
    await ask(page, `What is the status of ${asked.number}?`);
    await expect(lastReply(page)).toContainText(asked.number);
    const link = lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'Open shipment details' });
    await expect(link).toHaveAttribute('href', `/shipments/${asked.id}`);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${asked.id}$`));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // On a desktop the window floats and stays open (a phone closes it: see assistant.phone.spec.ts).
    await expect(panel(page)).toBeVisible();
  });

  test("another company's trip number is not turned into a link", async ({ page, request }) => {
    const theirs = await otherCompanyTripNumber(request);
    await loginUi(page, USERS.demoHead);
    await openPanel(page);
    await ask(page, `Tell me about ${theirs}`);
    await expect(lastReply(page)).toContainText(`I couldn't find shipment ${theirs}`);
    await expect(page.getByTestId('assistant-trip-link')).toHaveCount(0);
  });

  test('a follow-up stays in the same chat; New chat clears; History lists the old chat and reopening restores it', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await openPanel(page);
    await ask(page, 'Any approvals waiting for me?');
    await ask(page, 'And hello again');
    const messages = userMessages(page);
    await expect(messages).toHaveCount(2);
    await expect(messages.nth(1)).toContainText('And hello again');

    await page.getByTestId('assistant-new-chat').click();
    await expect(page.getByTestId('assistant-empty')).toBeVisible();
    await expect(messages).toHaveCount(0);

    await page.getByTestId('assistant-history-toggle').click();
    await expect(page.getByTestId('assistant-history')).toBeVisible();
    const old = page.getByTestId('assistant-conversation').filter({ hasText: 'Any approvals waiting for me?' }).first();
    await expect(old).toBeVisible();
    await old.click();
    await expect(page.getByTestId('assistant-history')).toHaveCount(0);
    await expect(messages).toHaveCount(2);
    await expect(messages.first()).toContainText('Any approvals waiting for me?');
    await expect(messages.nth(1)).toContainText('And hello again');
  });

  test('keyboard only: Enter sends, Shift+Enter adds a line, Esc closes and focus returns to the open button', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    const open = page.getByTestId('assistant-open');
    await open.focus();
    await page.keyboard.press('Enter');
    await expect(panel(page)).toBeVisible();
    const input = page.getByTestId('assistant-input');
    await expect(input).toBeFocused();

    await page.keyboard.type('first line');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('second line');
    await expect(input).toHaveValue('first line\nsecond line');
    await expect(userMessages(page)).toHaveCount(0); // Shift+Enter did not send

    await page.keyboard.press('Enter');
    await expect(userMessages(page).first()).toContainText('first line');
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(input).toHaveValue('');

    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await expect(open).toBeFocused();
  });

  test('Send is disabled while the box is empty; the close button closes the panel', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await openPanel(page);
    await expect(page.getByTestId('assistant-send')).toBeDisabled();
    await page.getByTestId('assistant-input').fill('   ');
    await expect(page.getByTestId('assistant-send')).toBeDisabled();
    await page.getByTestId('assistant-close').click();
    await expect(panel(page)).toBeHidden();
  });

  test('a carrier user has the assistant button, and it opens the chat', async ({ page }) => {
    await loginUi(page, USERS.carrier);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByTestId('assistant-open')).toHaveCount(1);
    await openPanel(page);
    await expect(panel(page)).toBeVisible();
  });
});

test.describe('Chat assistant: book a shipment (desktop)', () => {
  const futureDate = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const bookText = `book: pickup=Sriperumbudur Plant; drop=Kompally DC; pickupDate=${futureDate}; truckType=32ft SXL; material=Packed rice bags; packageQty=40; packageUnit=Bags; weight=14; weightUnit=tonnes; reportingAt=${futureDate}T09:00; sourcingMode=Contract`;
  const card = (page: Page) => page.getByTestId('assistant-action-card').last();

  test('a "Book a shipment" choice is offered', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await openPanel(page);
    await expect(page.getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' })).toBeVisible();
  });

  test('book via chat: card with lines, Confirm shows Booked link, and the link opens the shipment', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await openPanel(page);
    await ask(page, bookText);
    await expect(card(page)).toHaveAttribute('data-status', 'PENDING');
    const lines = card(page).getByTestId('assistant-action-line');
    await expect(lines.filter({ hasText: 'Sriperumbudur Plant' })).toHaveCount(1);
    await expect(lines.filter({ hasText: 'Kompally DC' })).toHaveCount(1);
    await expect(lines.filter({ hasText: '32ft SXL' })).toHaveCount(1);
    await expect(card(page).getByTestId('assistant-action-confirm')).toBeEnabled();

    await card(page).getByTestId('assistant-action-confirm').click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    const link = card(page).getByTestId('assistant-action-result-link');
    await expect(link).toHaveText('View shipment');
    const result = card(page).getByTestId('assistant-action-result');
    await expect(result).toContainText(/Booked [A-Z]{2,3}-\d+/);
    await expect(card(page).getByTestId('assistant-action-confirm')).toHaveCount(0);
    const number = (await result.textContent())!.match(/[A-Z]{2,3}-\d+/)![0];

    await link.click();
    await expect(page).toHaveURL(/\/shipments\/[^/]+$/);
    await expect(page.getByText(number).first()).toBeVisible();
  });

  test('Cancel shows Cancelled and removes the buttons', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await openPanel(page);
    await ask(page, bookText);
    await card(page).getByTestId('assistant-action-cancel').click();
    await expect(card(page)).toHaveAttribute('data-status', 'CANCELLED');
    await expect(card(page)).toContainText('Cancelled');
    await expect(card(page).getByTestId('assistant-action-confirm')).toHaveCount(0);
  });

  test('a reopened conversation shows the stored state of the card (confirmed and cancelled)', async ({ page }) => {
    await loginUi(page, USERS.demoAccounts);
    await openPanel(page);
    await ask(page, bookText);
    await card(page).getByTestId('assistant-action-confirm').click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    const number = (await card(page).getByTestId('assistant-action-result').textContent())!.match(/[A-Z]{2,3}-\d+/)![0];

    await page.getByTestId('assistant-new-chat').click();
    await ask(page, bookText.replace('Packed rice bags', 'Wheat flour'));
    await card(page).getByTestId('assistant-action-cancel').click();
    await expect(card(page)).toHaveAttribute('data-status', 'CANCELLED');

    await page.getByTestId('assistant-new-chat').click();
    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').nth(0).click();
    await expect(card(page)).toHaveAttribute('data-status', 'CANCELLED');

    await page.getByTestId('assistant-history-toggle').click();
    await page.getByTestId('assistant-conversation').nth(1).click();
    await expect(card(page)).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(card(page).getByTestId('assistant-action-result')).toContainText(number);
  });

  test('an invalid request shows no card and the reply explains', async ({ page }) => {
    await loginUi(page, USERS.demoHead);
    await openPanel(page);
    await ask(page, bookText.replace('Kompally DC', 'Atlantis Hub'));
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
    await expect(lastReply(page)).toContainText(/Atlantis Hub|drop/i);
  });
});

test.describe('Carrier chat assistant (desktop)', () => {
  test('a carrier accepts an offer by chat: card, Confirm, result shown', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const trip = await bookPune(anita, await refs(anita)); // Kaveri holds the offer

    await loginUi(page, USERS.carrier);
    await openPanel(page);
    await ask(page, `Accept ${trip.number}`);
    const card = page.getByTestId('assistant-action-card').last();
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    await expect(card.getByTestId('assistant-action-line').filter({ hasText: trip.number })).toHaveCount(1);
    await card.getByTestId('assistant-action-confirm').click();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    await expect(card.getByTestId('assistant-action-result')).toContainText(`Accepted ${trip.number}`);
    await expect(card.getByTestId('assistant-action-confirm')).toHaveCount(0);
    const status = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.status;
    expect(status).toBe('AWARDED');
  });
});
