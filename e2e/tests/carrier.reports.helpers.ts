import { dbJson } from './fleet.helpers';
import { uniq } from './helpers';

/**
 * Known trips for the carrier reports, written straight to the test database so every figure can be worked out by
 * hand. A new shipper and new cities keep the lane and scorecard rows exact whatever else the database holds.
 * All dates sit in last month (India), so the "last-month" period is stable on any day the suite runs.
 */
export function knownTrips() {
  const tag = uniq();
  const names = {
    shipper: `=Rpt Shipper ${tag}`,
    from: `Rptfrom ${tag}`,
    to: `Rptto ${tag}`,
    noCost: `Rptnocost ${tag}`,
  };
  dbJson(`
    const n = ${JSON.stringify(names)};
    const kaveri = (await p.company.findFirst({ where: { name: 'Kaveri Roadlines' } })).id;
    const other = (await p.company.findFirst({ where: { name: 'NorthStar Logistics' } })).id;
    const s = await p.company.create({ data: { name: n.shipper, type: 'SHIPPER' } });
    const addr = async (city) => (await p.address.create({ data: { companyId: s.id, name: city, city, line1: 'x', kind: 'BOTH' } })).id;
    const a = await addr(n.from); const b = await addr(n.to); const c = await addr(n.noCost);
    const now = new Date(Date.now() + 19800000);
    const at = (day, hour) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, day, hour || 6));
    await p.carrierRate.create({ data: { carrierId: kaveri, shipperId: s.id, origin: n.from, destination: n.to, truckType: '32ft SXL',
      rate: 40000, bandPct: 5, tripCost: 30000, validFrom: new Date('2020-01-01'), validTo: new Date('2099-01-01') } });
    const trip = (carrierId, drop, amount, more) => p.trip.create({ data: Object.assign({ shipperId: s.id, carrierId, pickupAddressId: a,
      dropAddressId: drop, truckType: '32ft SXL', pickupDate: at(3), awardedAt: at(2), awardedAmount: amount, budget: 987654, status: 'CLOSED' }, more) });
    const t1 = await trip(kaveri, b, 40000, { deliveredAt: at(5), promisedEta: at(6), podAcceptedAt: at(7) });
    await trip(kaveri, b, 50000, { deliveredAt: at(8), promisedEta: at(7), podAcceptedAt: at(12) });
    await trip(kaveri, c, 20000, {});
    await trip(kaveri, b, 99999, { status: 'CANCELLED' });
    await trip(other, b, 77777, {});
    const inv = (tripId, number, total, more) => p.invoice.create({ data: Object.assign({ tripId, carrierId: kaveri, number, freight: total, total }, more) });
    await inv(t1.id, 'RPT-1-' + s.id, 41000, { createdAt: at(8), dueDate: at(23), status: 'PAID', paidAt: at(18) });
    await inv(t1.id, 'RPT-0-' + s.id, 12345, { createdAt: at(8), dueDate: at(9), status: 'REPLACED' });
    out(true);
  `);
  return names;
}

/** Two more trips that count "as of today": one delivered and unbilled for 10 days, one invoice past its due date. */
export function openMoney() {
  dbJson(`
    const kaveri = (await p.company.findFirst({ where: { name: 'Kaveri Roadlines' } })).id;
    const s = await p.company.create({ data: { name: 'Rpt Open ' + Date.now(), type: 'SHIPPER' } });
    const ago = (d) => new Date(Date.now() - d * 86400000);
    await p.trip.create({ data: { shipperId: s.id, carrierId: kaveri, status: 'POD_RECEIVED', awardedAmount: 11000, deliveredAt: ago(11), podAcceptedAt: ago(10) } });
    const t = await p.trip.create({ data: { shipperId: s.id, carrierId: kaveri, status: 'INVOICED', awardedAmount: 7000 } });
    await p.invoice.create({ data: { tripId: t.id, carrierId: kaveri, number: 'RPT-DUE-' + s.id, freight: 7000, total: 7000, createdAt: ago(20), dueDate: ago(5) } });
    out(true);
  `);
}
