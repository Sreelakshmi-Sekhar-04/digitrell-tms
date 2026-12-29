import { test } from './helpers';
import { lateArrivalSeenByShipper } from './at-risk.helpers';

test('a driver reports a late arrival: the shipper sees why on the shipment and in the list (phone)', async ({ page, browser, request }) => {
  await lateArrivalSeenByShipper(page, browser, request, 'phone');
});
