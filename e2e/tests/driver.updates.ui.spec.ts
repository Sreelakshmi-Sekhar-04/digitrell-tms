import { USERS, asUser, expect, test } from './helpers';
import { refs, shipperHead } from './trips.helpers';
import { readyTrip } from './lr.helpers';
import { joinApp } from './driver.notify.helpers';

test.describe('Driver chat follows the carrier', () => {
  test('a carrier update appears in the open chat and the step choices move on', async ({ page, request }) => {
    test.setTimeout(120_000); // the bell polls every 30 s
    const anita = await shipperHead(request);
    const trip = await readyTrip(request, anita, await refs(anita));
    await joinApp(request, trip.driver.id);
    const vijay = await asUser(request, USERS.carrier);
    const phone = ((await (await vijay.get('/carrier/drivers')).json()).drivers as { id: string; phone: string }[]).find((d) => d.id === trip.driver.id)!.phone;
    await page.goto('/driver/login');
    await page.getByRole('textbox', { name: 'Mobile number' }).fill(phone);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Driver@1234');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/driver$/);
    await page.getByTestId('assistant-open').click();
    await page.locator(`[data-testid="driver-chat-row"][data-chat="${trip.id}"]`).getByRole('button').click();
    const chat = page.getByTestId('driver-chat');
    await expect(chat).toContainText(`${trip.number}: Pune`);
    await expect(chat).toContainText('ready for pickup');

    expect((await vijay.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' })).status()).toBe(200);
    // The open chat hears it from the bell's next poll, with no reload.
    await expect(chat).toContainText('Your transporter marked you at pickup.', { timeout: 90_000 });
    // The next step's choices are asked again: loaded is what is left to do.
    await expect(chat.getByRole('button', { name: /^Loaded/ }).last()).toBeEnabled();
  });
});
