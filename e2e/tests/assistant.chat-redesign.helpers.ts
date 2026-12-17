import type { Page } from '@playwright/test';
import { USERS, expect, loginUi } from './helpers';

/**
 * Shared steps for the chat redesign specs (desktop, tablet and phone): open the assistant, send typed text, and the
 * layout checks every width must pass (header, bubble sides and colours, pill chips, the composer, no sideways scroll).
 */
export const SHOTS = '../docs/assistant/screenshots/chat-redesign';
export const STREAM = '**/api/assistant/messages/stream';
/** brand-dark (#0A5360): the user's bubble, the primary pill and the send button. */
export const DARK_TEAL = 'rgb(10, 83, 96)';
/** The simulated 503 is logged by the browser itself; the app handles it. */
export const SIMULATED = /status of 503|net::ERR_TIMED_OUT|Failed to load resource/;

export const panel = (page: Page) => page.getByTestId('assistant-panel');
export const input = (page: Page) => page.getByTestId('assistant-input');
export const userMessages = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
export const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
export const lastReply = (page: Page) => replies(page).last();
export const chips = (page: Page) => lastReply(page).getByTestId('assistant-chip');
export const shot = (page: Page, name: string) => panel(page).screenshot({ path: `${SHOTS}/${name}.png` });

export async function openChat(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
  await expect(replies(page).first()).toContainText('What can I help you with today?');
}

export async function type(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press('Enter');
}

export async function settled(page: Page) {
  await expect(lastReply(page)).not.toHaveAttribute('data-status', 'streaming');
  await expect(input(page)).toBeEnabled();
}

/** Nothing in the page or the chat scrolls sideways. */
export async function noSidewaysScroll(page: Page) {
  const sizes = await page.evaluate(() => {
    const body = document.querySelector('[data-testid="assistant-body"]') as HTMLElement;
    const p = document.querySelector('[data-testid="assistant-panel"]') as HTMLElement;
    return {
      doc: document.documentElement.scrollWidth - window.innerWidth,
      body: body.scrollWidth - body.clientWidth,
      panel: p.scrollWidth - p.clientWidth,
      panelRight: p.getBoundingClientRect().right - window.innerWidth,
    };
  });
  expect(sizes.doc).toBeLessThanOrEqual(0);
  expect(sizes.body).toBeLessThanOrEqual(0);
  expect(sizes.panel).toBeLessThanOrEqual(0);
  expect(sizes.panelRight).toBeLessThanOrEqual(0);
}

/** The header of the reference: sparkle avatar, "AI assistant", the online line, and +, history and close. */
export async function checkHeader(page: Page) {
  const header = page.getByTestId('assistant-header');
  await expect(header.getByTestId('assistant-title')).toHaveText('AI assistant');
  await expect(header.getByTestId('assistant-presence')).toContainText('Online · asks before it changes anything');
  for (const id of ['assistant-new-chat', 'assistant-history-toggle', 'assistant-close']) await expect(header.getByTestId(id)).toBeVisible();
  // Only those three: no Main menu button, and no language chip anywhere in the chat.
  await expect(header.getByRole('button')).toHaveCount(3);
  await expect(page.getByTestId('assistant-voice-lang')).toHaveCount(0);
  // A dark teal title bar with white text and a shadow, so it reads as the header.
  const look = await header.evaluate((h) => ({ bg: getComputedStyle(h).backgroundImage, fg: getComputedStyle(h.querySelector('h2')!).color, shadow: getComputedStyle(h).boxShadow }));
  expect(look.bg).toContain('gradient');
  expect(look.fg).toBe('rgb(255, 255, 255)');
  expect(look.shadow).not.toBe('none');
  // The online line is read in full: never cut off, even beside four icons on a phone.
  const line = header.getByTestId('assistant-presence').locator('span').last();
  expect(await line.evaluate((el) => el.scrollHeight - el.clientHeight + (el.scrollWidth - el.clientWidth))).toBeLessThanOrEqual(0);
}

/**
 * User on the right in dark teal with white text, the assistant on the left in a white card beside the sparkle avatar,
 * a time under each, and the "Today" divider above the first message.
 */
export async function checkAlignment(page: Page) {
  const body = await page.getByTestId('assistant-messages').boundingBox();
  const mine = userMessages(page).last();
  const bubble = mine.locator('div').first();
  const b = (await bubble.boundingBox())!;
  expect(body!.x + body!.width - (b.x + b.width)).toBeLessThan(4);
  const colours = await bubble.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, fg: getComputedStyle(el).color }));
  expect(colours).toEqual({ bg: DARK_TEAL, fg: 'rgb(255, 255, 255)' });
  const myTime = mine.getByTestId('assistant-time');
  await expect(myTime).toHaveText(/\d{1,2}:\d{2}/);
  expect((await myTime.boundingBox())!.y).toBeGreaterThanOrEqual(b.y + b.height - 1);

  const first = replies(page).first();
  const avatar = first.getByTestId('assistant-avatar');
  await expect(avatar).toBeVisible();
  const a = (await avatar.boundingBox())!;
  expect(a.x - body!.x).toBeLessThan(4);
  const card = first.getByTestId('assistant-empty');
  const c = (await card.boundingBox())!;
  expect(c.x).toBeGreaterThan(a.x + a.width - 1);
  expect(await card.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');
  await expect(first.getByTestId('assistant-time')).toBeVisible();
  await expect(page.getByTestId('assistant-day').first()).toHaveText('Today');
  // A margin on both sides: assistant cards and choices stop short of the right edge, user bubbles of the left.
  const lastAi = replies(page).last();
  // The message column (card, choices, time) beside the avatar.
  const column = (await lastAi.locator(':scope > div').last().boundingBox())!;
  expect(body!.x + body!.width - (column.x + column.width)).toBeGreaterThanOrEqual(8);
  const chipRow = (await lastAi.getByTestId('assistant-chips').count()) ? await lastAi.getByTestId('assistant-chips').first().boundingBox() : null;
  if (chipRow) expect(body!.x + body!.width - (chipRow.x + chipRow.width)).toBeGreaterThanOrEqual(8);
}

/** Choices are pills: at most two plus More options; the icon is decoration, not part of the chip's name. */
export async function checkChips(page: Page) {
  const reply = lastReply(page);
  const shown = reply.getByTestId('assistant-chip');
  expect(await shown.count()).toBeLessThanOrEqual(2);
  await expect(reply.getByTestId('assistant-more')).toBeVisible();
  const first = shown.first();
  expect(await first.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius))).toBeGreaterThan(100);
  // Compact pills: 28 px with a mouse, 36 px on touch.
  expect((await first.boundingBox())!.height).toBeLessThanOrEqual(37);
  const label = (await first.getAttribute('data-value'))!;
  await expect(first).toHaveAccessibleName(label);
  await expect(first).toHaveText(label);
}

/** The composer of the reference: rounded "Ask anything…" box, paperclip, and a round dark teal send button. */
export async function checkComposer(page: Page) {
  await expect(input(page)).toHaveAttribute('placeholder', 'Ask anything…');
  await expect(page.getByTestId('assistant-attach')).toBeVisible();
  const send = page.getByTestId('assistant-send');
  await expect(send).toBeVisible();
  // Away from any hover colour, which fades in and out.
  await page.mouse.move(0, 0);
  const s = await send.evaluate((el) => ({ r: parseFloat(getComputedStyle(el).borderRadius), w: el.getBoundingClientRect().width }));
  expect(s.r).toBeGreaterThanOrEqual(s.w / 2 - 1);
  await expect.poll(() => send.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(DARK_TEAL);
  const box = page.getByTestId('assistant-composer');
  expect(await box.evaluate((el) => parseFloat(getComputedStyle(el).borderRadius))).toBeGreaterThanOrEqual(18);
  // The text box keeps the full width of the composer.
  const iw = (await input(page).boundingBox())!.width;
  const bw = (await box.boundingBox())!.width;
  expect(iw).toBeGreaterThan(bw - 16);
}
