import { USERS, asUser, expect, loginUi, test } from './helpers';
import { ownLane } from './trips.helpers';

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

test('the logistics head adds a capacity commitment and sees it in the tracking table', async ({ page, request, browser }) => {
  const anita = await asUser(request, USERS.shipperHead);
  const own = await ownLane(anita, 1);
  const carrier = own.carriers[0] as { id: string; name: string };
  const city = own.lane.destination as string;

  await loginUi(page, USERS.shipperHead, '/masters?tab=capacity');
  await page.getByRole('button', { name: '+ Add commitment' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel(/^Carrier/).selectOption(carrier.id);
  await d.getByLabel(/^Pickup city/).fill('Madurai');
  await d.getByLabel(/^Drop city/).fill(city);
  await d.getByRole('radio', { name: /^19/ }).check({ force: true });
  await d.getByRole('radio', { name: /^Daily/ }).check({ force: true });
  await d.getByLabel(/^Minimum commitment/).fill('1');
  await d.getByLabel(/^Maximum commitment/).fill('2');
  await d.getByLabel(/^Contract start/).fill(today());
  await d.getByLabel(/^Contract end/).fill(inDays(30));
  await d.getByRole('button', { name: 'Save commitment' }).click();
  await expect(page.getByText('Capacity commitment added.')).toBeVisible();

  await page.getByLabel(/^Carrier$/).first().selectOption(carrier.id);
  const row = page.getByRole('table', { name: 'Capacity commitments' }).getByRole('row', { name: new RegExp(carrier.name) });
  await expect(row).toContainText(`Madurai → ${city}`, { ignoreCase: true });
  await expect(row).toContainText('Daily');
  await expect(row).toContainText('1–2 trucks');
  await expect(row).toContainText('2 left');

  // A booking executive sees the table but cannot change it.
  const ctx = await browser.newContext();
  const exec = await ctx.newPage();
  await loginUi(exec, USERS.shipperExec, '/masters?tab=capacity');
  await expect(exec.getByRole('table', { name: 'Capacity commitments' }).getByRole('row', { name: new RegExp(carrier.name) })).toBeVisible();
  await expect(exec.getByRole('button', { name: '+ Add commitment' })).toHaveCount(0);
  await ctx.close();
});
