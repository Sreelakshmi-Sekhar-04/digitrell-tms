import type { Page } from '@playwright/test';
import { expect } from './helpers';

/**
 * The chat's choices. A reply shows two choices as chips and keeps the rest behind "More options", which opens as a
 * second reply (records and page links included). So a "choice" is looked for in the whole turn: every reply since the
 * last thing the user said. `expand` opens "More options" before choices are counted.
 */
export const CHOICE = '[data-testid="assistant-chip"], [data-testid="assistant-list-option"]';
/** Page links among the choices. */
export const LINK = 'a[data-testid="assistant-chip"], a[data-testid="assistant-list-option"]';
export const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const moreGroup = (page: Page) => page.getByRole('group', { name: 'More options' });
/** The latest reply that says something (the "More options" list is not one). */
export const lastReply = (page: Page) => replies(page).filter({ hasNot: moreGroup(page) }).last();
export const turn = (page: Page) =>
  page.locator(
    '[data-testid="assistant-message"][data-role="user"]:not(:has(~ [data-role="user"])) ~ [data-role="assistant"], ' +
      ':not(:has(> [data-role="user"])) > [data-testid="assistant-message"][data-role="assistant"]',
  );
export const choices = (page: Page) => turn(page).locator(CHOICE);
export const choice = (page: Page, name: string | RegExp) => choices(page).filter({ hasText: name });

/** Opens "More options" of the latest reply, when it has one. */
export async function expand(page: Page) {
  const more = lastReply(page).getByTestId('assistant-more');
  if ((await more.count()) && (await more.first().isEnabled())) {
    await more.first().click();
    await expect(turn(page).getByRole('group', { name: 'More options' }).last()).toBeVisible();
  }
}

/** Waits for the latest reply to finish, then shows all its choices. */
export async function settled(page: Page) {
  await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
  await expect(lastReply(page).locator('p, [data-testid="assistant-guide-detail"], [data-testid="assistant-action-card"]').first()).toBeVisible();
  await expand(page);
}

/** Taps a choice of the latest turn and waits for what follows. */
export async function tapChoice(page: Page, name: string | RegExp) {
  await settled(page);
  await choice(page, name).first().click();
  await settled(page);
}

/**
 * Keeps update notices out of the chat: they depend on what earlier tests did in the shared database, and arrive as the
 * chat's newest message. For tests about something else (notices have their own specs).
 */
export const quietNotices = (page: Page) =>
  page.route('**/api/notifications', (route) => route.fulfill({ json: { unreadCount: 0, notifications: [] } }));
