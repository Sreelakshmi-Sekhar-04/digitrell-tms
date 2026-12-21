import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, carrierAccepts, refs } from './trips.helpers';

test.describe('Notification bell (shipper)', () => {
  test('a carrier accept shows in the bell with a badge; opening the bell marks what it shows as seen; clicking opens the trip', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    // Start from an empty bell: past 99 unread the badge shows "99+", and one fewer could not be seen.
    expect((await anita.post('/notifications/read-all')).status()).toBe(200);
    const r = await refs(anita);
    const trip = await book(anita, r);
    const other = await book(anita, r);
    await carrierAccepts(request, trip.number, r.deccan);
    await carrierAccepts(request, other.number, r.deccan);

    await loginUi(page, USERS.shipperHead);
    const badge = page.getByTestId('notif-badge');
    await expect(badge).toBeVisible();
    const before = Number((await badge.textContent())!.replace(/[^0-9]/g, ''));
    expect(before).toBeGreaterThanOrEqual(2);

    await page.getByTestId('notif-bell').click();
    const list = page.getByTestId('notif-list');
    const item = list.getByText(`Deccan Freight Carriers accepted ${trip.number} (Chennai → Bengaluru) at ₹43,800`);
    await expect(item).toBeVisible();
    // Opening the bell clears the badge.
    await expect(page.getByTestId('notif-badge')).toHaveCount(0);
    expect((await (await anita.get('/notifications')).json()).unreadCount).toBe(0);
    await item.click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${trip.id}$`));
    await expect(page.getByRole('heading', { name: 'Accepted by Deccan Freight Carriers at ₹43,800 (contract rate)' })).toBeVisible();

    // A new notification brings the badge back.
    const third = await book(anita, r);
    await carrierAccepts(request, third.number, r.deccan);
    await page.reload();
    await expect(page.getByTestId('notif-badge')).toHaveText('1');
  });

  test('the bell is in the carrier header too', async ({ page }) => {
    await loginUi(page, USERS.carrier, '/carrier');
    await expect(page.getByRole('navigation', { name: 'Main', exact: true })).toBeVisible();
    await expect(page.getByTestId('notif-bell')).toHaveCount(1);
  });
});
