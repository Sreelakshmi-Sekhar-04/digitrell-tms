import type { Locator, Page } from '@playwright/test';
import { expect } from './helpers';

/**
 * Steps for the click-first chat menus (shipper and carrier). A reply shows its first two choices as chips and the
 * rest under "More options"; these helpers read and click a choice wherever it sits.
 */
export const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
export const lastReply = (page: Page) => replies(page).last();
export const userBubbles = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
export const panel = (page: Page) => page.getByTestId('assistant-panel');
export const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

/** The newest reply that is not a More options list, fixed by position. */
export async function current(page: Page): Promise<Locator> {
  // A More options list is a message of its own; the reply it belongs to is the one before it.
  const own = replies(page).filter({ hasNot: page.getByTestId('assistant-list') });
  return own.nth((await own.count()) - 1);
}

const ITEMS = '[data-testid="assistant-chip"], [data-testid="assistant-list-option"]';
const LIST_ROWS = '[data-testid="assistant-list-option"]';
const valuesOf = (where: Locator, sel: string) => where.locator(sel).evaluateAll((els) => els.map((e) => e.getAttribute('data-value') ?? ''));

/**
 * Opens More options of a reply, when it has one that is still closed. The rest of the choices arrive as a new list
 * message; returns it (the reply itself when there was nothing to open).
 */
async function expand(page: Page, reply: Locator): Promise<Locator> {
  const more = reply.getByTestId('assistant-more');
  if (!(await more.count())) return reply;
  await more.click();
  const list = lastReply(page);
  await expect(list.locator(LIST_ROWS).first()).toBeVisible();
  return list;
}

/** Every choice of a reply by its label: its chips, then the rows of More options (opened for the purpose). */
export async function choices(page: Page, reply: Locator): Promise<string[]> {
  await expect(reply).toHaveAttribute('data-status', 'done');
  const shown = await valuesOf(reply, ITEMS);
  const more = await expand(page, reply);
  return more === reply ? shown : [...shown, ...(await valuesOf(more, LIST_ROWS))];
}

/** A choice (a chip, or a row under More options) of a reply (default: the newest), opening More options when needed. */
export async function find(page: Page, label: string | RegExp, from?: Locator): Promise<Locator> {
  const reply = from ?? (await current(page));
  await expect(reply).toHaveAttribute('data-status', 'done');
  const item = reply.locator(ITEMS).filter({ hasText: label }).first();
  if (await item.count()) return item;
  // Under More options: opened now, or opened before (its list is the message that follows the reply).
  const opened = await expand(page, reply);
  const list = opened === reply ? reply.locator('xpath=following-sibling::li[.//*[@data-testid="assistant-list"]][1]') : opened;
  return list.locator(ITEMS).filter({ hasText: label }).first();
}

/** Clicks a choice (see find), then waits for the answer. */
export async function pick(page: Page, label: string | RegExp, from?: Locator, settle = true) {
  await (await find(page, label, from)).click();
  if (settle) await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
}

/** Types "menu": the chat answers with its main menu. */
export async function typeMenu(page: Page) {
  await page.getByTestId('assistant-input').fill('menu');
  await page.getByTestId('assistant-input').press('Enter');
  await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
}
