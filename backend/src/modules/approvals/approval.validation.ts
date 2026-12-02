import { Validator } from '../../validation/validator';

/** The reason given when rejecting: required, up to 200 characters. */
export function parseRejection(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'why you are rejecting', { required: true, max: 200 });
  v.done();
  return reason!;
}
