import type { Locator, Page } from '@playwright/test';
import { asUser, expect, loginUi } from './helpers';

/**
 * Shared steps for today's chat: a greeting, at most a couple of choices on each message with the rest behind
 * "More options", and one question at a time (answered by a choice or by typing).
 */
export const panel = (page: Page) => page.getByTestId('assistant-panel');
export const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
export const lastReply = (page: Page) => replies(page).last();
export const userBubbles = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
export const card = (page: Page) => lastReply(page).getByTestId('assistant-action-card');
export const detail = (page: Page) => lastReply(page).getByTestId('assistant-guide-detail');
export const settled = (page: Page) => expect(lastReply(page)).toHaveAttribute('data-status', 'done');

export const greetingFor = (name: string) =>
  new RegExp(`Good (morning|afternoon|evening), ${name}! 👋 Welcome back\\. What can I help you with today\\?`);

export const SHIPPER_MENU = ['Book a shipment', 'Track a shipment', 'View shipments', 'Find a carrier', 'Manage bookings', 'View exceptions', 'Ask something else'];

export async function openAssistant(page: Page, user: { email: string; password: string }) {
  // Older notifications would arrive in the chat as messages of their own (they have their own spec): read them first.
  const api = await asUser(page.request, user);
  expect((await api.post('/notifications/read-all', {})).ok()).toBeTruthy();
  await loginUi(page, user);
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
  await expect(replies(page).first()).toBeVisible();
}

const match = (page: Page, items: Locator, name: string | RegExp) =>
  typeof name === 'string' ? items.and(page.locator(`[data-value="${name.replace(/"/g, '\\"')}"]`)) : items.filter({ hasText: name });

/**
 * The message that asked, and the choices it offers. When "More options" was already opened, the last message is that
 * list: the question is the one before it.
 */
async function current(page: Page) {
  await settled(page);
  let at = (await replies(page).count()) - 1;
  const opened = at > 0 && (await replies(page).nth(at).getByTestId('assistant-list').count()) > 0;
  if (opened) at -= 1;
  const message = replies(page).nth(at);
  const rest = replies(page).nth(at + 1);
  const more = message.getByTestId('assistant-more');
  const all = message.getByTestId('assistant-chip').or(message.getByTestId('assistant-list-option')).or(rest.getByTestId('assistant-list-option'));
  return { message, rest, more, all, opened };
}

/**
 * Everything the last message offers (opening "More options" when there is one), narrowed to `name`. Records and
 * links count as choices. Use it for presence, absence and text assertions.
 */
export async function offered(page: Page, name?: string | RegExp): Promise<Locator> {
  const { rest, more, all } = await current(page);
  if (await more.count()) {
    await more.click();
    await expect(rest.getByTestId('assistant-list')).toBeVisible();
  }
  return name === undefined ? all : match(page, all, name);
}

/** The labels of everything the last message offers, in order. */
export async function offeredLabels(page: Page) {
  return (await offered(page)).evaluateAll((els) => els.map((e) => e.getAttribute('data-value')));
}

/** Taps a choice of the last message (behind "More options" if need be) and waits for the answer. */
export async function choose(page: Page, name: string | RegExp) {
  const { rest, more, all } = await current(page);
  const here = match(page, all, name);
  await expect(here.or(more).first()).toBeVisible();
  if (!(await here.count())) {
    await more.click();
    await expect(rest.getByTestId('assistant-list')).toBeVisible();
  }
  const before = await replies(page).count();
  const link = await here.first().evaluate((e) => e.tagName === 'A');
  await here.first().click();
  if (!link) await expect.poll(() => replies(page).count()).toBeGreaterThan(before);
  // Answered, or failed: the test says which it expects.
  if (!link) await expect(lastReply(page)).toHaveAttribute('data-status', /^(done|error)$/);
}

/** Types an answer (or a request) in the message box and sends it. */
export async function say(page: Page, text: string) {
  const before = await replies(page).count();
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
  await expect.poll(() => replies(page).count()).toBeGreaterThan(before);
  await settled(page);
}

/** Back to the main menu, from anywhere. */
export async function mainMenu(page: Page) {
  const before = await replies(page).count();
  await page.getByTestId('assistant-menu').click();
  await expect.poll(() => replies(page).count()).toBeGreaterThan(before);
  await settled(page);
}

/** Confirms the card in the last reply and waits for the app's own result line. */
export async function confirmCard(page: Page) {
  const c = card(page);
  await expect(c).toBeVisible();
  await c.getByTestId('assistant-action-confirm').click();
  await expect(c.getByTestId('assistant-action-result')).toBeVisible();
  return c;
}

// ---------- the short booking: pickup, drop, material, weight, time, then the summary card ----------

export const summary = (page: Page) => page.getByTestId('assistant-action-card').last();
export const line = (page: Page, label: string) => summary(page).locator(`[data-testid="assistant-action-line"][data-label="${label}"]`);
/** The carriers the card will ask (the checklist under its lines). */
export const askedCarriers = (page: Page) => summary(page).locator('fieldset');
export const asked = (page: Page, text: string | RegExp) => expect(lastReply(page)).toContainText(text);

export async function startBooking(page: Page, user: { email: string; password: string }) {
  await openAssistant(page, user);
  await choose(page, 'Book a shipment');
  await asked(page, 'Pickup from?');
}

export interface Goods {
  pickup: string;
  drop: string;
  material?: string;
  weight?: string;
}

/** Answers the five questions and waits for the card. The one date and time input starts at tomorrow 9:00. */
export async function bookToCard(page: Page, g: Goods) {
  await choose(page, g.pickup);
  await asked(page, 'Drop to?');
  await choose(page, g.drop);
  await asked(page, 'Material?');
  await say(page, g.material ?? 'Wheat atta');
  await asked(page, 'Weight?');
  await say(page, g.weight ?? '8 tonnes');
  await asked(page, 'Pickup time?');
  await lastReply(page).getByTestId('assistant-picker-ok').click();
  await expect(summary(page)).toHaveAttribute('data-status', 'PENDING');
}

/** Changes one line of the summary card. */
export async function changeLine(page: Page, key: string, fill: (editor: Locator) => Promise<unknown>) {
  await summary(page).locator(`[data-testid="summary-edit"][data-key="${key}"]`).first().click();
  const editor = summary(page).getByTestId('summary-editor');
  await expect(editor).toBeVisible();
  await fill(editor);
  await editor.getByTestId('summary-save').click();
}

/** Opens the editor of a detail the card does not show yet (+ Add a detail). */
export async function addDetail(page: Page, key: string) {
  await summary(page).getByTestId('summary-add-link').click();
  await summary(page).getByTestId('summary-add').selectOption(key);
  const editor = summary(page).getByTestId('summary-editor');
  await expect(editor).toBeVisible();
  return editor;
}

export async function saveDetail(page: Page) {
  await summary(page).getByTestId('summary-save').click();
  await expect(summary(page).getByTestId('summary-editor')).toHaveCount(0);
}

/** Puts the card on the wanted way of finding a carrier (the server picks the first one). */
export async function useMode(page: Page, mode: 'Contract' | 'Broadcast') {
  await expect(line(page, 'Carrier search')).toBeVisible();
  if (!(await line(page, 'Carrier search').innerText()).includes(`${mode}:`)) await summary(page).getByTestId('assistant-switch').click();
  await expect(line(page, 'Carrier search')).toContainText(`${mode}:`);
}

/** Confirm on the card; the shipment number it reports. */
export async function confirmBooking(page: Page) {
  await summary(page).getByTestId('assistant-action-confirm').click();
  await expect(summary(page)).toHaveAttribute('data-status', 'CONFIRMED');
  const text = (await summary(page).getByTestId('assistant-action-result').textContent()) ?? '';
  return /SH-\d+/.exec(text)![0];
}
