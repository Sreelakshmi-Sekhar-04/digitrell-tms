import { Validator } from '../../validation/validator';
import { TRUCK_TYPES } from '../../constants/master.constants';
import { DAY_MS } from '../../constants/time.constants';
import { istToday } from '../../utils/date.utils';
import { MAX_DAYS_AHEAD } from './booking.constants';

/**
 * Reads and checks the booking form's own fields (no database). Address and contract checks
 * happen in the service, which then calls `v.done()`.
 */
export function parseBookingFields(v: Validator, body: Record<string, unknown>) {
  const pickupAddressId = v.text('pickupAddressId', 'the pickup address', { required: true });
  const dropAddressId = v.text('dropAddressId', 'the drop address', { required: true });
  const pickupDate = v.text('pickupDate', 'the pickup date', { required: true });
  const truckType = v.oneOf('truckType', 'truck type', TRUCK_TYPES);
  const material = v.text('material', 'what is being moved', { required: true, max: 80 });
  const weightRaw = body.weightTonnes;
  const weight = typeof weightRaw === 'number' ? weightRaw : Number(String(weightRaw ?? '').replace(',', '.'));
  if (weightRaw == null || weightRaw === '' || !Number.isFinite(weight))
    v.fail('weightTonnes', 'Enter the weight in tonnes, e.g. 14.');
  else if (weight <= 0 || weight > 60) v.fail('weightTonnes', 'Weight must be between 0.1 and 60 tonnes.');
  const receiverContact = v.text('receiverContact', 'the receiver contact', { max: 80 });
  const reference = v.text('reference', 'your reference', { max: 40 });
  const notes = v.text('notes', 'notes', { max: 200 });
  const deliveryOrderNo = v.text('deliveryOrderNo', 'the delivery order number', { max: 40 });
  const reportingRaw = v.text('reportingAt', 'the reporting time');
  return {
    pickupAddressId,
    dropAddressId,
    pickupDate,
    truckType,
    material,
    weight,
    receiverContact,
    reference,
    notes,
    deliveryOrderNo,
    reportingRaw,
  };
}

/** Pickup date rules: a real date, not in the past, at most MAX_DAYS_AHEAD days ahead. */
export function checkPickupDate(v: Validator, pickupDate: string | null) {
  if (!pickupDate) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pickupDate) || Number.isNaN(Date.parse(pickupDate)))
    v.fail('pickupDate', 'Choose a valid date.');
  else if (pickupDate < istToday()) v.fail('pickupDate', 'Pickup date cannot be in the past.');
  else if (Date.parse(pickupDate) - Date.parse(istToday()) > MAX_DAYS_AHEAD * DAY_MS)
    v.fail('pickupDate', `Book at most ${MAX_DAYS_AHEAD} days ahead.`);
}

/** Reporting time: date and time (India) the truck must be at the plant. */
export function parseReportingAt(v: Validator, reportingRaw: string | null): Date | null {
  if (!reportingRaw) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(reportingRaw) || Number.isNaN(Date.parse(`${reportingRaw}:00+05:30`))) {
    v.fail('reportingAt', 'Choose the date and time the truck must be at the plant.');
    return null;
  }
  const reportingAt = new Date(`${reportingRaw}:00+05:30`);
  if (reportingAt.getTime() < Date.now()) v.fail('reportingAt', 'Reporting time cannot be in the past.');
  return reportingAt;
}
