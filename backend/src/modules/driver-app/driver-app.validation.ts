import { Validator } from '../../validation/validator';
import { FIELD_REPORT_KINDS, type FieldReportInput } from '../field-reports/field-report.service';
import { DRIVER_STEPS } from './driver-app.constants';
import type { StepInput } from './driver-app.service';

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

export function parseStep(body: Record<string, unknown>): StepInput {
  const v = new Validator(body);
  const step = v.oneOf('step', 'a step', DRIVER_STEPS);
  const location = v.text('location', 'where you are', { max: 80, required: body.step === 'LOCATION' });
  const eta = dateTime(v, 'eta', 'the expected arrival');
  v.done();
  return { step: step!, location, eta };
}

export function parseReport(body: Record<string, unknown>): FieldReportInput {
  const v = new Validator(body);
  const kind = v.oneOf('kind', 'what happened', FIELD_REPORT_KINDS);
  const description = v.text('description', 'what happened', { required: true, max: 500 });
  const location = v.text('location', 'the location', { max: 120 });
  const occurredAt = dateTime(v, 'occurredAt', 'when it happened');
  if (occurredAt && occurredAt.getTime() > Date.now() + 5 * 60_000) v.fail('occurredAt', 'The time cannot be in the future.');
  v.done();
  return { kind: kind!, description: description!, location, occurredAt };
}

export function parseDriverPod(body: Record<string, unknown>) {
  const v = new Validator(body);
  const lrNumber = v.text('lrNumber', 'the LR number', { max: 30 });
  const remarks = v.text('remarks', 'remarks', { max: 200 });
  v.done();
  return { lrNumber, remarks };
}
