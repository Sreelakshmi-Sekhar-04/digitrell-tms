import { USERS, asUser, expect, test } from './helpers';
import { carrierRow, chooseMethod, chooseRoute, fillDetails, openBooking, pickTruck } from './booking.form.helpers';
import { ownLane } from './trips.helpers';
import { pickedUpTrip } from './carrier-history.helpers';

test('the contract carrier row shows what is left this month, the route limit when tighter, and warnings from own shipments', async ({ page, request }) => {
  const anita = await asUser(request, USERS.shipperHead);
  const own = await ownLane(anita, 2);
  const [c0, c1] = own.carriers as { id: string; name: string }[];
  const addresses = (await (await anita.get('/addresses')).json()).addresses as { id: string; name: string; city: string }[];
  const label = (id: unknown) => {
    const a = addresses.find((x) => x.id === id)!;
    return `${a.name}, ${a.city}`;
  };

  // c0: a monthly total of 10 and a lane limit of 3 (tighter), two late pickups. c1: no limits, no shipments yet.
  expect((await anita.patch(`/carriers/${c0.id}`, { monthlyShipmentLimit: 10 })).status()).toBe(200);
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 5.5 * 3600_000 + 60 * 86400_000).toISOString().slice(0, 10);
  expect(
    (
      await anita.post('/capacity-commitments', {
        carrierId: c0.id, origin: 'Madurai', destination: own.lane.destination, truckType: '19ft', unit: 'SHIPMENTS', period: 'MONTHLY',
        minQty: 0, maxQty: 3, validFrom: today, validTo: end, allowExtra: false,
      })
    ).status(),
  ).toBe(201);
  await pickedUpTrip(request, anita, own, c0.id, 4);
  await pickedUpTrip(request, anita, own, c0.id, 3);

  await openBooking(page);
  await chooseMethod(page, 'Contract');
  await chooseRoute(page, label(own.booking.pickupAddressId), label(own.booking.dropAddressId));
  await pickTruck(page, '19ft');
  await fillDetails(page, '7');

  const row0 = carrierRow(page, c0.name);
  await expect(row0.getByTestId('carrier-capacity')).toHaveText('8 of 10 shipments left this month');
  await expect(row0.getByTestId('carrier-route-capacity')).toContainText('Route limit: 1 of 3 shipments left this month');
  await expect(row0.getByTestId('carrier-warning')).toHaveText(/Late to pickup on 2 of the last 2 shipments/);
  expect(await row0.getByTestId('carrier-warning').evaluate((e) => getComputedStyle(e.parentElement!).color)).toBe('rgb(180, 83, 9)');

  // On-time is this shipper's own deliveries (none yet); the suggestion never lands on the row with the warning.
  await expect(row0.getByTestId('carrier-ontime')).toHaveText('No history with you yet');
  await expect(row0).not.toContainText('Suggested');
  await expect(row0).not.toContainText(/Score/);
  await expect(carrierRow(page, c1.name)).toContainText('Suggested: Cheapest with no issues on record');

  const row1 = carrierRow(page, c1.name);
  await expect(row1.getByTestId('carrier-capacity')).toHaveCount(0);
  await expect(row1.getByTestId('carrier-warning')).toHaveCount(0);
  await expect(row1.getByTestId('carrier-no-history')).toHaveText('No history with you yet');
});
