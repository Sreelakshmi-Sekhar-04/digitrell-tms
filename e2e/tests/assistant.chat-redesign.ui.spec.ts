import type { Page } from '@playwright/test';
import { USERS, asUser, expect, test, uniq } from './helpers';
import { book, carrierAccepts, refs } from './trips.helpers';
import {
  SIMULATED,
  STREAM,
  checkAlignment,
  checkChips,
  checkComposer,
  checkHeader,
  chips,
  input,
  lastReply,
  noSidewaysScroll,
  openChat,
  panel,
  replies,
  settled,
  shot,
  type,
  userMessages,
} from './assistant.chat-redesign.helpers';

/**
 * The assistant chat redesign (docs/assistant/screenshots/chat-redesign/00-reference.png): white header with the
 * online line, grey conversation with a "Today" divider, dark teal user bubbles on the right, white assistant cards
 * beside a sparkle avatar on the left, pill choices, and a rounded "Ask anything…" composer with a round send button.
 * Every check also proves the chat still works the same: typing, choices, AI replies, errors, both desks, booking and
 * tracking. Phone and tablet variants: assistant.chat-redesign.phone.spec.ts and .tablet.spec.ts.
 */

const summary = (page: Page) => page.getByTestId('assistant-action-card').last();

test.describe('Assistant chat redesign (1440 × 900)', () => {
  test('1 layout: header, conversation and composer in a narrow panel without sideways scroll', async ({ page }) => {
    await openChat(page);
    const box = (await panel(page).boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(400);
    expect(box.x + box.width).toBeLessThanOrEqual(1440);
    const body = page.getByTestId('assistant-body');
    expect(await body.evaluate((el) => getComputedStyle(el.parentElement!.parentElement!).backgroundColor)).toBe('rgb(245, 247, 246)');
    await checkComposer(page);
    await noSidewaysScroll(page);
    await shot(page, '01-desktop-welcome');
  });

  test('2 header: sparkle avatar, "AI assistant", online line, and new chat, history and close', async ({ page }) => {
    await openChat(page);
    await checkHeader(page);
    // History opens and closes, new chat starts again, close hides the panel: the icons keep their jobs.
    await page.getByTestId('assistant-history-toggle').click();
    await expect(page.getByTestId('assistant-history-toggle')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('assistant-history-toggle').click();
    await type(page, 'hello');
    await expect(userMessages(page)).toHaveCount(1);
    await page.getByTestId('assistant-new-chat').click();
    await expect(userMessages(page)).toHaveCount(0);
    await page.getByTestId('assistant-close').click();
    await expect(panel(page)).toBeHidden();
    await expect(page.getByTestId('assistant-open')).toBeVisible();
  });

  test('3 alignment: user right in dark teal, assistant left in a white card with the avatar, times under each', async ({ page }) => {
    await openChat(page);
    await type(page, 'hello');
    await expect(lastReply(page)).toContainText('Hello Anita!');
    await checkAlignment(page);
    await shot(page, '02-desktop-alignment');
  });

  test.describe('long text', () => {
  test.use({ allowedConsole: SIMULATED });
  test('4 long messages wrap inside their bubbles', async ({ page }) => {
    await openChat(page);
    await page.route(STREAM, (route) =>
      route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'ASSISTANT_NOT_CONFIGURED', message: 'x' } }) }),
    );
    const long = `Please check ${'SH-0000001/LONGREFERENCE'.repeat(12)} and also ${'the pickup timing for tomorrow morning '.repeat(8)}`;
    await type(page, long);
    const bubble = userMessages(page).last().locator('div').first();
    await expect(bubble).toContainText('LONGREFERENCE');
    const list = (await page.getByTestId('assistant-messages').boundingBox())!;
    const b = (await bubble.boundingBox())!;
    expect(b.width).toBeLessThanOrEqual(list.width * 0.85);
    expect(b.height).toBeGreaterThan(60);
    await noSidewaysScroll(page);
  });
  });

  test('5 Send button sends once and clears the box', async ({ page }) => {
    await openChat(page);
    await expect(page.getByTestId('assistant-send')).toBeDisabled();
    await input(page).fill('hello');
    await page.getByTestId('assistant-send').click();
    await expect(userMessages(page)).toHaveCount(1);
    await expect(userMessages(page).last()).toContainText('hello');
    await expect(input(page)).toHaveValue('');
    await expect(lastReply(page)).toContainText('Hello Anita!');
  });

  test('6 Enter sends; a second Enter does not send twice', async ({ page }) => {
    await openChat(page);
    const calls: string[] = [];
    page.on('request', (r) => {
      if (r.method() === 'POST' && r.url().includes('/assistant/messages/stream')) calls.push(r.postDataJSON().message);
    });
    await page.route(STREAM, async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      await route.continue();
    });
    await input(page).fill('please tell me what you are able to do here');
    await input(page).press('Enter');
    await input(page).press('Enter');
    await settled(page);
    await expect(userMessages(page)).toHaveCount(1);
    expect(calls).toHaveLength(1);
  });

  test('7 Shift+Enter adds a new line and sends nothing', async ({ page }) => {
    await openChat(page);
    await input(page).fill('first line');
    await input(page).press('Shift+Enter');
    await input(page).pressSequentially('second line');
    await expect(input(page)).toHaveValue('first line\nsecond line');
    await expect(userMessages(page)).toHaveCount(0);
  });

  test('8 choices are pills with an icon: at most two, then More options', async ({ page }) => {
    await openChat(page);
    await checkChips(page);
    await expect(chips(page).first().locator('[data-icon]')).toHaveAttribute('aria-hidden', 'true');
  });

  test('9 More options opens the rest inside the conversation', async ({ page }) => {
    await openChat(page);
    const before = await replies(page).count();
    await lastReply(page).getByTestId('assistant-more').click();
    await expect(replies(page)).toHaveCount(before + 1);
    const list = lastReply(page).getByTestId('assistant-list');
    await expect(list).toBeVisible();
    await expect(list.getByTestId('assistant-list-option').filter({ hasText: 'Find a carrier' })).toBeVisible();
    await expect(replies(page).first().getByTestId('assistant-more')).toHaveCount(0);
    await shot(page, '03-desktop-more-options');
  });

  test('10 AI replies arrive in the assistant card', async ({ page }) => {
    await openChat(page);
    await type(page, 'what is the difference between a quote and an award?');
    await settled(page);
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page)).toContainText('I can look up a trip by its number');
    await expect(lastReply(page).getByTestId('assistant-time')).toBeVisible();
  });

  test('11 loading: the typing indicator shows while the reply is on its way', async ({ page }) => {
    await openChat(page);
    await page.route(STREAM, async (route) => {
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await type(page, 'what can you help me with on this page today');
    await expect(lastReply(page).getByTestId('assistant-typing')).toBeVisible();
    await expect(page.getByTestId('assistant-presence')).toContainText('Working on it');
    await shot(page, '04-desktop-typing');
    await settled(page);
    await expect(lastReply(page).getByTestId('assistant-typing')).toHaveCount(0);
  });

  test.describe('errors', () => {
    test.use({ allowedConsole: SIMULATED });
    test('12 not understood and errors: the reply suggests next steps; a failed request offers Try again', async ({ page }) => {
      await openChat(page);
      await page.route(STREAM, (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'ASSISTANT_NOT_CONFIGURED', message: 'The assistant is not set up on this server yet.' } }),
        }),
      );
      // A request the app knows is still answered without the AI.
      await type(page, 'which carriers run Chennai to Bengaluru for us?');
      await expect(lastReply(page)).toContainText('How would you like to look for a carrier?');
      await type(page, 'what is the weather like on mars today?');
      // No AI on this server: the text is not understood, so the reply says so and suggests what to do.
      await expect(lastReply(page)).toContainText(`Sorry, I didn't understand "what is the weather like`);
      await expect(lastReply(page)).toContainText('"book a shipment", "track SH-24150"');
      await expect(lastReply(page).getByTestId('assistant-error')).toHaveCount(0);
      await expect(chips(page)).toHaveCount(2);
      await expect(lastReply(page).getByTestId('assistant-more')).toBeVisible();
      await shot(page, '05-desktop-error');
      await chips(page).first().click();
      await expect(lastReply(page)).not.toHaveAttribute('data-status', 'error');

      // A request that fails (network) keeps its message, Try again, and the next steps.
      await page.unroute(STREAM);
      await page.route(STREAM, (route) => route.abort('timedout'));
      await type(page, 'what can you help me with on this page today');
      await expect(lastReply(page).getByTestId('assistant-error')).toBeVisible();
      await expect(lastReply(page).getByTestId('assistant-retry')).toBeVisible();
      await expect(chips(page).first()).toBeVisible();
      await shot(page, '05b-desktop-network-error');
    });

    test('12b typed "cancel" with nothing open is answered with suggestions, not a setup message', async ({ page }) => {
      await openChat(page);
      await page.route(STREAM, (route) =>
        route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'ASSISTANT_NOT_CONFIGURED', message: 'x' } }) }),
      );
      await type(page, 'cancel');
      await expect(lastReply(page)).not.toContainText("isn't set up");
      await expect(lastReply(page)).toContainText(/Sorry, I didn't understand|Nothing to cancel|What can I help/);
      await expect(chips(page).first()).toBeVisible();
      await shot(page, '05c-desktop-cancel');
    });
  });

  test('13 shipper: the shipper menu, with booking first', async ({ page }) => {
    await openChat(page);
    await expect(chips(page).first()).toHaveText('Book a shipment');
    await lastReply(page).getByTestId('assistant-more').click();
    await expect(lastReply(page).getByTestId('assistant-list-option').filter({ hasText: 'Manage bookings' })).toBeVisible();
  });

  test.describe('carrier', () => {
    test.use({ allowedConsole: SIMULATED });
    test('14 carrier: the same look, the carrier menu, and no booking', async ({ page }) => {
      await openChat(page, USERS.carrier);
      await checkHeader(page);
      await checkChips(page);
      await expect(chips(page).first()).toHaveText('Available shipments');
      await lastReply(page).getByTestId('assistant-more').click();
      await expect(lastReply(page)).not.toContainText('Book a shipment');
      await type(page, 'hello');
      await expect(lastReply(page)).toContainText('Hello Vijay!');
      await checkAlignment(page);
      await noSidewaysScroll(page);
      await shot(page, '06-desktop-carrier');
    });
  });

  test('15 booking and tracking still work: repeat a shipment to the summary card, confirm it, then track', async ({ page, request }) => {
    // A past contract shipment to repeat, with goods no other test uses.
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const material = `Redesign check ${uniq()}`;
    const past = await book(anita, r, { sourcingMode: 'CONTRACT', carrierIds: [r.kaveri], materials: [{ name: material, packageQty: 12, packageUnit: 'Drums' }], weightTonnes: 10 });
    expect((await carrierAccepts(request, past.number, r.kaveri)).status()).toBe(200);

    await openChat(page);
    await chips(page).filter({ hasText: /^Book a shipment$/ }).click();
    await expect(lastReply(page)).toContainText('Based on your previous shipments, would you like to repeat one of these?');
    await shot(page, '07-desktop-booking-choice');
    await lastReply(page).locator('[data-testid="assistant-chip"], [data-testid="assistant-list-option"]').filter({ hasText: past.number }).first().click();
    await expect(lastReply(page)).toContainText('How would you like to book your shipment?');
    await lastReply(page).getByTestId('assistant-chip').filter({ hasText: /^Contract Booking$/ }).click();
    // The next valid day at the usual time is suggested in the schedule block; Continue keeps it.
    const schedule = page.locator('[data-testid="assistant-group"][data-group="trip"]:not([aria-disabled="true"])');
    await schedule.getByTestId('assistant-group-ok').click();

    // The editable summary card: pill buttons, a Change link on each line.
    const card = summary(page);
    await expect(card).toBeVisible();
    await expect(card.getByTestId('summary-edit').first()).toBeVisible();
    const confirmBtn = card.getByTestId('assistant-action-confirm');
    expect(await confirmBtn.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius))).toBeGreaterThan(100);
    await noSidewaysScroll(page);
    await shot(page, '08-desktop-summary');
    await confirmBtn.click();
    await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
    const booked = /SH-\d+/.exec((await card.getByTestId('assistant-action-result').textContent()) ?? '')![0];
    expect(booked).not.toBe(past.number);
    await shot(page, '09-desktop-booked');

    // Tracking: the trip just accepted shows in the chat with a link to its page.
    await page.getByTestId('assistant-new-chat').click();
    await type(page, `track ${past.number}`);
    await settled(page);
    await expect(lastReply(page)).toContainText(past.number);
    await shot(page, '10-desktop-tracking');
  });

  test('16 responsive: desktop, laptop, tablet and phone widths keep the layout and never scroll sideways', async ({ page }) => {
    await openChat(page);
    await type(page, 'hello');
    await expect(lastReply(page)).toContainText('Hello Anita!');
    for (const [w, h, name] of [
      [1440, 900, 'desktop'],
      [1280, 720, 'laptop'],
      [768, 1024, 'tablet'],
      [390, 844, 'phone'],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await expect(panel(page)).toBeVisible();
      const box = (await panel(page).boundingBox())!;
      if (w < 640) expect(box.width).toBe(w);
      else expect(box.width).toBeLessThanOrEqual(400);
      await checkHeader(page);
      await checkAlignment(page);
      await checkComposer(page);
      await noSidewaysScroll(page);
      await shot(page, `11-responsive-${name}-${w}`);
    }
  });
});
