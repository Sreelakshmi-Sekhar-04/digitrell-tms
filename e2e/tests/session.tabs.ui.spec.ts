import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, refs } from './trips.helpers';

/** Two tabs of one browser share the session: a tab never goes on showing one user's screens with another's session. */
const accountMenu = (page: Page) => page.getByRole('button', { name: /^Account menu/ });
/** A mark that a reload wipes, so the tests can tell a tab that started again from one that only changed route. */
const mark = (page: Page) => page.evaluate(() => ((window as unknown as { __tabMark?: boolean }).__tabMark = true));
const marked = (page: Page) => page.evaluate(() => !!(window as unknown as { __tabMark?: boolean }).__tabMark).catch(() => true);

test('another tab signs in as another user: this tab reloads and shows none of the first user’s data or chat', async ({ page, context, request }) => {
  const anita = await asUser(request, USERS.shipperHead);
  const trip = await book(anita, await refs(anita));
  const said = `Private note ${Date.now()}`;

  await loginUi(page, USERS.shipperHead, '/shipments');
  await expect(page.getByText(trip.number).first()).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await page.getByTestId('assistant-input').fill(said);
  await page.getByTestId('assistant-input').press('Enter');
  await expect(page.locator('[data-testid="assistant-message"][data-role="assistant"]').last()).toHaveAttribute('data-status', 'done');
  await expect(page.getByTestId('assistant-panel')).toContainText(said);
  await mark(page);

  // Tab B shows the sign-in form while the first user's token is still stored (its "who am I" fails), so signing in
  // there replaces one user's token with another's without a sign-out in between.
  const other = await context.newPage();
  await other.route('**/api/auth/me', (route) => route.fulfill({ status: 500, json: { error: { message: 'unavailable' } } }));
  await loginUi(other, USERS.otherShipper);
  await expect(accountMenu(other)).toContainText(USERS.otherShipper.name);

  await expect.poll(() => marked(page)).toBe(false);
  await expect(accountMenu(page)).toContainText(USERS.otherShipper.name);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText(trip.number)).toHaveCount(0);
  await expect(page.getByText(USERS.shipperHead.name)).toHaveCount(0);
  // The chat is loaded after the page: wait for its button (or the open panel) before looking which it is.
  const open = page.getByTestId('assistant-open');
  await expect(page.locator('[data-testid="assistant-open"]:visible, [data-testid="assistant-panel"]:visible').first()).toBeVisible();
  if (await open.isVisible()) await open.click();
  await expect(page.getByTestId('assistant-panel')).toBeVisible();
  await expect(page.getByTestId('assistant-message').first()).toBeVisible();
  await expect(page.getByTestId('assistant-panel')).not.toContainText(said);
  expect(await page.evaluate((text) => Object.values({ ...sessionStorage }).some((v) => String(v).includes(text)), said)).toBe(false);
});

test('signing out in one tab signs the other tab out too', async ({ page, context }) => {
  await loginUi(page, USERS.shipperHead, '/shipments');
  await expect(accountMenu(page)).toBeVisible();
  const other = await context.newPage();
  await other.goto('/shipments');
  await expect(accountMenu(other)).toBeVisible();

  await accountMenu(page).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(other).toHaveURL(/\/login/);
  await expect(other.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(accountMenu(other)).toHaveCount(0);
});

test('a half-filled booking stays with the user who typed it, not the next one on this browser', async ({ page }) => {
  const note = `Call the gate ${Date.now()}`;
  const signOut = async () => {
    await accountMenu(page).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login/);
  };
  // The method is the first thing the form shows; the note only appears with the details.
  const broadcast = page.getByRole('radio', { name: /^Broadcast/ });
  const drafts = () => page.evaluate(() => Object.entries({ ...localStorage }).filter(([k]) => k.startsWith('dtms.bookingDraft')).map(([k, v]) => [k, String(v)]));

  // A draft from before drafts were per user is kept for the user who opens the form.
  await loginUi(page, USERS.shipperHead, '/shipments');
  await expect(accountMenu(page)).toBeVisible(); // signed in before going on
  await page.evaluate((notes) => localStorage.setItem('dtms.bookingDraft', JSON.stringify({ notes, sourcingMode: 'BROADCAST' })), note);
  await page.goto('/shipments/new');
  await expect.poll(async () => (await drafts()).map(([k, v]) => k !== 'dtms.bookingDraft' && v.includes(note))).toEqual([true]);
  await expect(broadcast).toBeChecked();
  await signOut();

  await loginUi(page, USERS.otherShipper, '/shipments/new');
  await expect(accountMenu(page)).toContainText(USERS.otherShipper.name);
  await expect.poll(async () => (await drafts()).length).toBe(2);
  await expect(broadcast).toBeVisible();
  await expect(broadcast).not.toBeChecked();
  expect((await drafts()).filter(([, v]) => v.includes(note))).toHaveLength(1); // still only under the first user
  await signOut();

  await loginUi(page, USERS.shipperHead, '/shipments/new');
  await expect(broadcast).toBeChecked();
});
