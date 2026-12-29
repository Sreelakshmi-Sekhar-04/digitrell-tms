import { EWB_CANCEL_REASONS, EWB_EXTEND_REASONS, EWB_VEHICLE_REASONS } from '../../constants/eway.constants';
import { Validator } from '../../validation/validator';
import { isVehicleNo, normaliseVehicle, PINCODE } from './eway.rules';

const codes = <T extends { code: string }>(l: readonly T[]) => l.map((x) => x.code);

/** Normalises an optional e-way bill number; returns an error message when it is not 12 digits. */
export function readEwayBill(raw: unknown): { value: string | null; error?: string } {
  const n = typeof raw === 'string' ? raw.replace(/\s+/g, '') : '';
  if (!n) return { value: null };
  return /^\d{12}$/.test(n) ? { value: n } : { value: null, error: 'An e-way bill number has 12 digits.' };
}

function number12(v: Validator, key: string, raw: unknown) {
  const r = readEwayBill(raw);
  if (r.error) v.fail(key, r.error);
  else if (!r.value) v.fail(key, 'Enter the 12-digit e-way bill number.');
  return r.value;
}

function vehicle(v: Validator, key: string, label: string, required = true) {
  const s = v.text(key, label, { required, max: 20 });
  if (!s) return null;
  const n = normaliseVehicle(s);
  if (!isVehicleNo(n)) {
    v.fail(key, 'Enter the vehicle number like KL01AB1234.');
    return null;
  }
  return n;
}

export function parseGenerate(body: Record<string, unknown>) {
  const v = new Validator(body);
  const distanceKm = body.distanceKm == null || body.distanceKm === '' ? null : v.int('distanceKm', 'the distance in km', 1, 4000);
  if (typeof body.withVehicle !== 'boolean' && body.withVehicle != null) v.fail('withVehicle', 'Send withVehicle as true or false.');
  v.done();
  return { distanceKm, withVehicle: body.withVehicle === true };
}

export function parseRequestData(body: Record<string, unknown>) {
  const v = new Validator(body);
  const invoiceId = v.text('invoiceId', 'the invoice', { max: 60 });
  const note = v.text('note', 'the note', { max: 300 });
  const fields = Array.isArray(body.fields)
    ? body.fields.filter((f): f is string => typeof f === 'string' && f.length > 0 && f.length < 60).slice(0, 30)
    : [];
  if (!fields.length) v.fail('fields', 'Choose what the shipper needs to fill in.');
  v.done();
  return { invoiceId, fields, note };
}

export function parseFetch(body: Record<string, unknown>) {
  const v = new Validator(body);
  const number = number12(v, 'number', body.number);
  const invoiceId = v.text('invoiceId', 'the invoice', { required: true, max: 60 });
  v.done();
  return { number: number!, invoiceId: invoiceId! };
}

export function parseManual(body: Record<string, unknown>) {
  const v = new Validator(body);
  const number = number12(v, 'number', body.number);
  const validUntil = v.date('validUntil', 'the validity date', { required: true });
  const invoiceId = v.text('invoiceId', 'the invoice', { max: 60 });
  const reason = v.text('reason', 'why it is entered by hand', { required: true, max: 200 });
  v.done();
  return { number: number!, validUntil: validUntil!, invoiceId, reason: reason! };
}

export function parseVehicle(body: Record<string, unknown>) {
  const v = new Validator(body);
  const vehicleNo = vehicle(v, 'vehicleNo', 'the vehicle number');
  const reasonCode = v.oneOf('reasonCode', 'a reason', codes(EWB_VEHICLE_REASONS));
  const remark = v.text('remark', 'the remark', { max: 200 });
  const fromPlace = v.text('fromPlace', 'where the vehicle is changed', { required: true, max: 60 });
  const fromStateCode = v.text('fromStateCode', 'the state code', { required: true, max: 2 });
  if (fromStateCode && !/^\d{2}$/.test(fromStateCode)) v.fail('fromStateCode', 'Enter the 2-digit GST state code.');
  v.done();
  return { vehicleNo: vehicleNo!, reasonCode: reasonCode!, remark: remark ?? undefined, fromPlace: fromPlace!, fromStateCode: fromStateCode! };
}

export function parseCancel(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reasonCode = v.oneOf('reasonCode', 'a reason', codes(EWB_CANCEL_REASONS));
  const remark = v.text('remark', 'the remark', { required: true, max: 200 });
  v.done();
  return { reasonCode: reasonCode!, remark: remark! };
}

export function parseExtend(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reasonCode = v.oneOf('reasonCode', 'a reason', codes(EWB_EXTEND_REASONS));
  const remark = v.text('remark', 'the remark', { required: true, max: 200 });
  const remainingKm = v.int('remainingKm', 'the remaining distance in km', 1, 4000);
  const fromPlace = v.text('fromPlace', 'where the vehicle is now', { required: true, max: 60 });
  const fromPincode = v.text('fromPincode', 'the pincode', { required: true, max: 6 });
  if (fromPincode && !PINCODE.test(fromPincode)) v.fail('fromPincode', 'Enter a 6-digit pincode.');
  const fromStateCode = v.text('fromStateCode', 'the state code', { required: true, max: 2 });
  if (fromStateCode && !/^\d{2}$/.test(fromStateCode)) v.fail('fromStateCode', 'Enter the 2-digit GST state code.');
  v.done();
  return { reasonCode: reasonCode!, remark: remark!, remainingKm: remainingKm!, fromPlace: fromPlace!, fromPincode: fromPincode!, fromStateCode: fromStateCode! };
}

export function parseConsolidate(body: Record<string, unknown>) {
  const v = new Validator(body);
  const ids = Array.isArray(body.ewbIds) ? [...new Set(body.ewbIds.filter((x): x is string => typeof x === 'string'))] : [];
  if (ids.length < 2) v.fail('ewbIds', 'Choose at least two e-way bills.');
  const fromPlace = v.text('fromPlace', 'where the vehicle is', { max: 60 });
  const fromStateCode = v.text('fromStateCode', 'the state code', { max: 2 });
  if (fromStateCode && !/^\d{2}$/.test(fromStateCode)) v.fail('fromStateCode', 'Enter the 2-digit GST state code.');
  v.done();
  return { ewbIds: ids, fromPlace, fromStateCode };
}
