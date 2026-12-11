import { Validator } from '../../validation/validator';
import { DRIVER_EXCEPTION_REASONS, DRIVER_STEPS, type DriverExceptionReason } from '../../constants/portal.constants';

const dateTime = (v: Validator, key: string, label: string) => {
  const s = v.text(key, label, { max: 40 });
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    v.fail(key, `Enter ${label} as a date and time.`);
    return null;
  }
  return d;
};

/**
 * One driver step. Only the fields a step needs are read: an ETA when departing, a place for a location
 * update, quantities for delivery. Anything else in the body (rates, carrier, shipment ids) is ignored.
 */
export function parseDriverStep(body: Record<string, unknown>) {
  const v = new Validator(body);
  const step = v.oneOf('step', 'a step', DRIVER_STEPS)!;
  const location = v.text('location', 'where you are', { max: 80, required: step === 'LOCATION' });
  const eta = dateTime(v, 'eta', 'the expected arrival');
  // Optional note for any step (the photo comes as the `photo` file field).
  const remarks = v.text('remarks', 'remarks', { max: 200 });
  let delivered: { goodQty: number; damagedQty: number; remarks: string | null } | null = null;
  if (step === 'DELIVERED') {
    const goodQty = v.int('goodQty', 'units handed over in good order', 0, 1_000_000);
    const damagedQty =
      body.damagedQty == null || body.damagedQty === '' ? 0 : v.int('damagedQty', 'damaged units', 0, 1_000_000);
    if (goodQty != null && damagedQty != null) delivered = { goodQty, damagedQty, remarks };
  }
  v.done();
  return { step, location, eta, delivered, remarks };
}

/** A problem reported by the driver (multipart fields or JSON). */
export function parseDriverIssue(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.oneOf('reason', 'what happened', Object.keys(DRIVER_EXCEPTION_REASONS) as DriverExceptionReason[])!;
  const description = v.text('description', 'a few words on what happened', { required: true, max: 200 });
  const location = v.text('location', 'where you are', { max: 80 });
  const newEta = dateTime(v, 'newEta', 'the new expected arrival');
  v.done();
  return { reason, description: description!, location, newEta };
}

export function parsePodRemarks(body: Record<string, unknown>) {
  const v = new Validator(body);
  const remarks = v.text('remarks', 'remarks', { max: 200 });
  v.done();
  return { remarks };
}
