import { expect, test } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { refs } from './trips.helpers';

/**
 * Pickup slots: 1-hour windows inside the pickup address's working hours, at least 2 hours ahead; a slot is full when
 * the address's trucks-per-slot limit is reached, and the booking itself refuses a full slot. Only the company's own
 * pickups; carriers cannot use the chat's slots.
 */
const IST = (days = 0) => new Date(Date.now() + 5.5 * 3600_000 + days * 86400_000).toISOString().slice(0, 10);

type Slots = {
  date: string;
  hoursKnown: boolean;
  capacity: number | null;
  slots: { time: string; booked: number; available: boolean; reason?: string }[];
  alternatives: { date: string; time: string }[];
};

async function bayAddress(anita: Awaited<ReturnType<typeof asUser>>, hours: string | null, slotCapacity: number | null) {
  const res = await anita.post('/addresses', {
    name: `Bay DC ${uniq()}`,
    city: 'Chennai',
    line1: 'Bay road',
    kind: 'PICKUP',
    ...(hours ? { hours } : {}),
    ...(slotCapacity ? { slotCapacity } : {}),
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).address as { id: string; name: string; slotCapacity: number | null };
}

test.describe('Pickup slots', () => {
  test('slots follow the working hours and start at least 2 hours ahead', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    // Ambattur DC works 08:00–20:00: tomorrow has the twelve hours 08:00 to 19:00.
    const t = (await (await anita.get(`/bookings/slots?pickupAddressId=${r.ambattur}&date=${IST(1)}`)).json()) as Slots;
    expect(t.hoursKnown).toBe(true);
    expect(t.slots.map((s) => s.time)).toEqual(['08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19'].map((h) => `${h}:00`));
    // Today: nothing inside the next two hours.
    const today = (await (await anita.get(`/bookings/slots?pickupAddressId=${r.ambattur}&date=${IST(0)}`)).json()) as Slots;
    for (const s of today.slots) expect(Date.parse(`${IST(0)}T${s.time}:00+05:30`)).toBeGreaterThanOrEqual(Date.now() + 2 * 3600_000 - 60_000);
    // Dates outside today..60 days are refused.
    expect((await anita.get(`/bookings/slots?pickupAddressId=${r.ambattur}&date=${IST(-1)}`)).status()).toBe(400);
  });

  test('a full slot is marked, refused at preview and booking, and the next free days are offered', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const bay = await bayAddress(anita, '09:00-11:00', 1);
    expect(bay.slotCapacity).toBe(1);
    const day = IST(1);
    const body = (at: string) => ({
      pickupAddressId: bay.id,
      dropAddressId: r.hosur,
      pickupDate: day,
      reportingAt: `${day}T${at}`,
      truckType: '32ft MXL',
      materials: [{ name: 'Slot test goods', packageQty: 5, packageUnit: 'Cartons' }],
      weightTonnes: 10,
    });
    const slots = async (d = day) => (await (await anita.get(`/bookings/slots?pickupAddressId=${bay.id}&date=${d}`)).json()) as Slots;

    expect((await slots()).slots.map((s) => [s.time, s.available])).toEqual([
      ['09:00', true],
      ['10:00', true],
    ]);
    expect((await anita.post('/bookings', body('09:00'))).status()).toBe(201);
    const after = await slots();
    expect(after.slots[0]).toMatchObject({ time: '09:00', booked: 1, available: false, reason: 'FULL' });
    expect(after.alternatives).toEqual([]);

    // The same hour again: refused with the reason, at preview and at booking.
    for (const path of ['/bookings/preview', '/bookings']) {
      const res = await anita.post(path, body('09:30'));
      expect(res.status()).toBe(400);
      expect((await res.json()).error.fields.reportingAt).toContain('is full');
    }

    // Both hours full: none left that day, the next day is offered.
    expect((await anita.post('/bookings', body('10:00'))).status()).toBe(201);
    const none = await slots();
    expect(none.slots.every((s) => !s.available)).toBe(true);
    expect(none.alternatives[0]).toEqual({ date: IST(2), time: '09:00' });
  });

  test('an address without working hours offers every hour and says so; a cancelled booking frees its slot', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const open = await bayAddress(anita, null, null);
    const s = (await (await anita.get(`/bookings/slots?pickupAddressId=${open.id}&date=${IST(2)}`)).json()) as Slots;
    expect(s.hoursKnown).toBe(false);
    expect(s.slots).toHaveLength(24);
    expect(s.slots.every((x) => x.available)).toBe(true);

    const bay = await bayAddress(anita, '9am-10am', 1);
    const made = await anita.post('/bookings', {
      pickupAddressId: bay.id,
      dropAddressId: r.hosur,
      pickupDate: IST(2),
      reportingAt: `${IST(2)}T09:15`,
      truckType: '32ft MXL',
      materials: [{ name: 'Slot test goods', packageQty: 5, packageUnit: 'Cartons' }],
      weightTonnes: 10,
    });
    expect(made.status()).toBe(201);
    const trip = (await made.json()).trip as { id: string };
    const full = (await (await anita.get(`/bookings/slots?pickupAddressId=${bay.id}&date=${IST(2)}`)).json()) as Slots;
    expect(full.slots).toEqual([{ time: '09:00', booked: 1, available: false, reason: 'FULL' }]);
    expect((await anita.post(`/trips/${trip.id}/cancel`, { reason: 'ORDER_CANCELLED' })).status()).toBe(200);
    const freed = (await (await anita.get(`/bookings/slots?pickupAddressId=${bay.id}&date=${IST(2)}`)).json()) as Slots;
    expect(freed.slots).toEqual([{ time: '09:00', booked: 0, available: true }]);
  });

  test('only the company’s own pickups; carriers cannot read the chat’s slots', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const meera = await asUser(request, USERS.otherShipper);
    expect((await meera.get(`/bookings/slots?pickupAddressId=${r.ambattur}&date=${IST(1)}`)).status()).toBe(404);
    // A drop-only address is not a pickup.
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.get(`/assistant/guide/booking-slots?pickup=${encodeURIComponent('Ambattur DC, Chennai')}&date=${IST(1)}`)).status()).toBe(403);
    const chat = await anita.get(`/assistant/guide/booking-slots?pickup=${encodeURIComponent('Ambattur DC, Chennai')}&date=${IST(1)}`);
    expect(chat.status()).toBe(200);
    expect(((await chat.json()) as Slots).slots).toHaveLength(12);
    expect((await meera.get(`/assistant/guide/booking-slots?pickup=${encodeURIComponent('Ambattur DC, Chennai')}&date=${IST(1)}`)).status()).toBe(404);
  });
});
