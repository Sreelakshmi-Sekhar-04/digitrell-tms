import { Validator } from '../../validation/validator';
import type { ConfirmInput } from './consignee-app.service';

export function parseReady(body: Record<string, unknown>) {
  const v = new Validator(body);
  const note = v.text('note', 'the note', { max: 200 });
  v.done();
  return note;
}

/** Receipt: time and quantities received, shortage and damage, remarks, accept or reject (a reason is required). */
export function parseConfirm(body: Record<string, unknown>): ConfirmInput {
  const v = new Validator(body);
  const receivedQty = v.int('receivedQty', 'the quantity received', 0, 1_000_000);
  const shortageQty = v.has('shortageQty') && body.shortageQty !== '' ? v.int('shortageQty', 'the short quantity', 0, 1_000_000) : 0;
  const damagedQty = v.has('damagedQty') && body.damagedQty !== '' ? v.int('damagedQty', 'the damaged quantity', 0, 1_000_000) : 0;
  const remarks = v.text('remarks', 'remarks', { max: 500 });
  const decision = v.oneOf('decision', 'accept or reject', ['ACCEPTED', 'REJECTED'] as const);
  const rejectReason = v.text('rejectReason', 'the reason', { max: 300, required: decision === 'REJECTED' });
  let receivedAt = new Date();
  const rawAt = v.text('receivedAt', 'when you received it', { max: 40 });
  if (rawAt) {
    const d = new Date(rawAt);
    if (Number.isNaN(d.getTime())) v.fail('receivedAt', 'Enter when you received it as a date and time.');
    else if (d.getTime() > Date.now() + 5 * 60_000) v.fail('receivedAt', 'The receipt time cannot be in the future.');
    else receivedAt = d;
  }
  if (((shortageQty ?? 0) > 0 || (damagedQty ?? 0) > 0) && !remarks)
    v.fail('remarks', 'Describe the shortage or damage.');
  v.done();
  return {
    receivedAt,
    receivedQty: receivedQty!,
    shortageQty: shortageQty ?? 0,
    damagedQty: damagedQty ?? 0,
    remarks,
    decision: decision!,
    rejectReason: decision === 'REJECTED' ? rejectReason : null,
  };
}
