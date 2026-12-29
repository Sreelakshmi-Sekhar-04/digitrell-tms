import type { Page } from '@playwright/test';
import { quietNotices } from './assistant.chat.helpers';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { awardedTrip, bookPune, refs, setPolicy, shipperHead } from './trips.helpers';

/** "By shipment" as separate chats: a list, one chat opened on its own with its own composer, and Back. */
type Trip = { id: string; number: string };

async function openList(page: Page, request: Parameters<typeof asUser>[0], trips: Trip[]) {
  const uid = (await (await (await asUser(request, USERS.shipperHead)).get('/auth/me')).json()).user.id as string;
  const messages = trips.map((t, i) => ({ id: `s${i}`, role: 'assistant', content: `**${t.number}** accepted`, status: 'done', trips: [], at: new Date(Date.now() - (i + 1) * 60_000).toISOString(), tripId: t.id, trip: { number: t.number, route: 'Pune → Hyderabad', status: 'AWARDED' }, keepLive: true }));
  await page.addInitScript(
    ([u, m]) => {
      if (sessionStorage.getItem('seeded-chats')) return;
      sessionStorage.setItem('seeded-chats', '1');
      sessionStorage.setItem(`assistant.chat.v1.shipper.${u}`, JSON.stringify({ v: 1, conversationId: null, open: true, draft: '', messages: m, talk: null }));
      localStorage.setItem('assistant.view', 'shipment');
    },
    [uid, messages] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('assistant-groups')).toBeVisible({ timeout: 60_000 });
}

async function twoTrips(request: Parameters<typeof asUser>[0]) {
  const anita = await shipperHead(request);
  await setPolicy(anita);
  const r = await refs(anita);
  return [await awardedTrip(request, anita, r, { pune: true }), await awardedTrip(request, anita, r, { pune: true })] as const;
}

const row = (page: Page, t: Trip) => page.getByTestId('assistant-group').filter({ hasText: t.number });
const box = (page: Page) => page.getByTestId('assistant-panel').locator('textarea');
const chat = (page: Page) => page.getByTestId('assistant-chat-messages');

async function walk(page: Page, request: Parameters<typeof asUser>[0], shot: string) {
  await quietNotices(page);
  await loginUi(page, USERS.shipperHead, '/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
  const [a, b] = await twoTrips(request);
  await openList(page, request, [a, b]);

  // The list: General pinned first, no composer.
  await expect(page.getByTestId('assistant-group').first()).toContainText('General');
  await expect(box(page)).toHaveCount(0);
  await page.screenshot({ path: `test-results/shots/chats-list-${shot}.png` });

  await row(page, a).getByRole('button').click();
  await expect(page.getByTestId('assistant-chat-header')).toContainText(a.number);
  await expect(box(page)).toHaveAttribute('placeholder', `Message about ${a.number}`);
  await expect(chat(page)).not.toContainText(b.number);
  await box(page).fill('which shipment is this?');
  await box(page).press('Enter');
  await expect(chat(page)).toContainText(`This is the chat of ${a.number}.`);
  await box(page).fill('half written');
  await page.screenshot({ path: `test-results/shots/chats-one-${shot}.png` });

  // Each chat keeps its own draft.
  await page.getByTestId('assistant-chat-back').click();
  await expect(row(page, a).getByRole('button')).toBeFocused();
  await row(page, b).getByRole('button').click();
  await expect(box(page)).toHaveValue('');
  await expect(chat(page)).not.toContainText(a.number);
  await page.getByTestId('assistant-chat-back').click();

  // General does not get the shipment chat's messages.
  await page.getByTestId('assistant-group').first().getByRole('button').click();
  await expect(chat(page)).not.toContainText('which shipment is this?');
  await page.getByTestId('assistant-chat-back').click();

  // The unsent draft is still there after Back.
  await row(page, a).getByRole('button').click();
  await expect(box(page)).toHaveValue('half written');
  await page.screenshot({ path: `test-results/shots/chats-draft-kept-${shot}.png` });
  await page.getByTestId('assistant-chat-back').click();

  // A question waiting in General is not answered by what is typed in another chat.
  await page.getByTestId('assistant-group').first().getByRole('button').click();
  await box(page).fill('book a shipment');
  await box(page).press('Enter');
  await expect(box(page)).toHaveAttribute('placeholder', 'Type a place or city', { timeout: 30_000 });
  await page.screenshot({ path: `test-results/shots/chats-question-${shot}.png` });
  await page.getByTestId('assistant-chat-back').click();
  await row(page, b).getByRole('button').click();
  await expect(box(page)).toHaveAttribute('placeholder', `Message about ${b.number}`);
  await box(page).fill('which shipment is this?');
  await box(page).press('Enter');
  await expect(chat(page)).toContainText(`This is the chat of ${b.number}.`);
  await expect(chat(page)).not.toContainText('Continue booking');
  await page.getByTestId('assistant-chat-back').click();
  await page.getByTestId('assistant-group').first().getByRole('button').click();
  await expect(box(page)).toHaveAttribute('placeholder', 'Type a place or city');
  await expect(chat(page)).not.toContainText(`This is the chat of ${b.number}.`);
  await page.getByTestId('assistant-chat-back').click();

  // A refresh keeps the open chat and its draft.
  await row(page, a).getByRole('button').click();
  await page.waitForTimeout(500); // the snapshot is saved after a short pause
  await page.reload();
  await expect(page.getByTestId('assistant-chat-header')).toContainText(a.number, { timeout: 60_000 });
  await expect(box(page)).toHaveValue('half written');

  // Escape goes back to the list, and only then closes.
  await box(page).press('Escape');
  await expect(page.getByTestId('assistant-groups')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('assistant-panel')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test('separate chats at desktop width', async ({ page, request }) => {
  await walk(page, request, '1440');
});

test('separate chats at phone width: 44px Back, no sideways scroll', async ({ browser, request }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await walk(page, request, '390');
  await page.getByTestId('assistant-open').click();
  if (await page.getByTestId('assistant-groups').isVisible()) await page.getByTestId('assistant-group').first().getByRole('button').click();
  const back = await page.getByTestId('assistant-chat-back').boundingBox();
  expect(back!.width).toBeGreaterThanOrEqual(44);
  expect(back!.height).toBeGreaterThanOrEqual(44);
  await context.close();
});

const newChat = (page: Page) => page.getByTestId('assistant-new-chat').click();
const back = (page: Page) => page.getByTestId('assistant-chat-back').click();
const send = async (page: Page, text: string) => {
  await box(page).fill(text);
  await box(page).press('Enter');
};
const openRow = (page: Page, t: Trip) => row(page, t).getByRole('button').click();
const openGeneral = (page: Page) => page.getByTestId('assistant-group').first().getByRole('button').click();
const mine = (page: Page, text: string) => chat(page).locator('[data-testid="assistant-message"][data-role="user"]').filter({ hasText: text });

test('New chat clears General only: shipment chats keep messages, draft, question and card, also after a refresh and a past chat', async ({ page, request }) => {
  await quietNotices(page);
  await loginUi(page, USERS.shipperHead, '/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
  const [a, b] = await twoTrips(request);
  const anita = await shipperHead(request);
  const open = await bookPune(anita, await refs(anita));
  await openList(page, request, [a, b]);

  await openGeneral(page);
  await send(page, 'a general remark');
  await expect(chat(page)).toContainText('I can look up');
  await back(page);
  await openRow(page, b);
  await send(page, `cancel: trip=${open.number}; reason=NO_SUITABLE_QUOTE`);
  const card = chat(page).getByTestId('assistant-action-card');
  await expect(card).toHaveAttribute('data-status', 'PENDING');
  await back(page);
  await openRow(page, a);
  await send(page, 'gate 4 is closed');
  await expect(chat(page)).toContainText('I can look up');
  await send(page, 'book a shipment');
  await expect(box(page)).toHaveAttribute('placeholder', 'Type a place or city', { timeout: 30_000 });
  await box(page).fill('half written');

  // From inside a shipment chat, New chat goes to a fresh General.
  await newChat(page);
  await expect(page.getByTestId('assistant-chat-header')).toContainText('General');
  await expect(chat(page)).toContainText('Welcome back');
  await expect(chat(page)).not.toContainText('a general remark');
  await expect(box(page)).toHaveValue('');
  await back(page);
  await page.screenshot({ path: 'test-results/shots/chats-after-new-chat.png' });

  const kept = async () => {
    await openRow(page, a);
    await expect(mine(page, 'gate 4 is closed')).toHaveCount(1);
    await expect(box(page)).toHaveValue('half written');
    await expect(box(page)).toHaveAttribute('placeholder', 'Type a place or city');
    await back(page);
    await openRow(page, b);
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    await back(page);
  };
  await kept();

  // The Timeline shows the fresh chat only.
  await page.getByTestId('assistant-view-timeline').click();
  await expect(page.getByTestId('assistant-messages')).toContainText('Welcome back');
  await expect(page.getByTestId('assistant-messages')).not.toContainText('gate 4 is closed');
  await page.getByTestId('assistant-view-shipment').click();

  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByTestId('assistant-groups')).toBeVisible({ timeout: 60_000 });
  await kept();

  // The shipment chat goes on and remembers.
  await openRow(page, a);
  await box(page).fill('');
  await send(page, 'cancel'); // closes the booking question
  await expect(box(page)).toHaveAttribute('placeholder', `Message about ${a.number}`);
  await send(page, 'what did i say here?');
  await expect(chat(page)).toContainText('Earlier here: gate 4 is closed');
  await back(page);

  // A past chat replaces General and the Timeline; nothing shows twice.
  await page.getByTestId('assistant-history-toggle').click();
  await page.getByTestId('assistant-panel').getByRole('button', { name: /a general remark/ }).first().click();
  await expect(chat(page)).toContainText('a general remark');
  await back(page);
  await openRow(page, a);
  await expect(mine(page, 'gate 4 is closed')).toHaveCount(1);
  await back(page);
  await openRow(page, b);
  await expect(card).toHaveCount(1);
  await card.getByTestId('assistant-action-confirm').click();
  await expect(card).toHaveAttribute('data-status', 'CONFIRMED');
});

test('New chat while a shipment chat is waiting for its reply does not lose it', async ({ page, request }) => {
  await quietNotices(page);
  await loginUi(page, USERS.shipperHead, '/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
  const [a, b] = await twoTrips(request);
  await openList(page, request, [a, b]);
  await page.route('**/api/assistant/messages/stream', async (route) => {
    await new Promise((r) => setTimeout(r, 4000));
    await route.continue();
  });
  await openRow(page, a);
  await send(page, 'which shipment is this?');
  await newChat(page);
  await expect(page.getByTestId('assistant-chat-header')).toContainText('General');
  await expect(chat(page)).toContainText('Welcome back');
  await back(page);
  await openRow(page, a);
  await expect(chat(page)).toContainText(`This is the chat of ${a.number}.`, { timeout: 30_000 });
});

test('signing out clears the shipment chats too', async ({ page, request }) => {
  await quietNotices(page);
  await loginUi(page, USERS.shipperHead, '/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
  const [a, b] = await twoTrips(request);
  await openList(page, request, [a, b]);
  await openRow(page, a);
  await send(page, 'gate 4 is closed');
  await expect(chat(page)).toContainText('I can look up');
  await newChat(page);
  await page.getByRole('button', { name: /^Account menu/ }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  expect(await page.evaluate(() => Object.values({ ...sessionStorage }).some((v) => String(v).includes('gate 4 is closed')))).toBe(false);
});
