import { Validator } from '../../validation/validator';
import { RECEIPT_OUTCOMES } from '../../constants/portal.constants';

/**
 * The consignee's receipt. Received date and time defaults to now; quantities are optional for a full receipt.
 * A shortage or damage needs a count; a rejection needs a reason.
 */
export function parseReceipt(body: Record<string, unknown>) {
  const v = new Validator(body);
  const outcome = v.oneOf('outcome', 'whether you accept the delivery', RECEIPT_OUTCOMES)!;
  let receivedAt = new Date();
  const raw = v.text('receivedAt', 'when you received it', { max: 40 });
  if (raw) {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) v.fail('receivedAt', 'Enter when you received it as a date and time.');
    else if (d.getTime() > Date.now() + 5 * 60_000) v.fail('receivedAt', 'The received time cannot be in the future.');
    else receivedAt = d;
  }
  const opt = (k: string, label: string) => (body[k] == null || body[k] === '' ? null : v.int(k, label, 0, 1_000_000));
  const receivedQty = opt('receivedQty', 'units received');
  const shortQty = opt('shortQty', 'units short') ?? 0;
  const damagedQty = opt('damagedQty', 'damaged units') ?? 0;
  const remarks = v.text('remarks', 'remarks', { max: 400 });
  const rejectReason = v.text('rejectReason', 'why you are rejecting it', {
    max: 400,
    required: outcome === 'REJECTED',
  });
  if (outcome === 'ACCEPTED_WITH_DISCREPANCY' && !shortQty && !damagedQty && !v.fields.shortQty && !v.fields.damagedQty)
    v.fail('shortQty', 'Enter how many units are short or damaged.');
  if (outcome === 'ACCEPTED_WITH_DISCREPANCY' && !remarks && !v.fields.remarks)
    v.fail('remarks', 'Describe the shortage or damage.');
  v.done();
  return { outcome, receivedAt, receivedQty, shortQty, damagedQty, remarks, rejectReason };
}

export function parseReadiness(body: Record<string, unknown>) {
  const v = new Validator(body);
  const note = v.text('note', 'a note for the driver', { max: 200 });
  v.done();
  return { note };
}
