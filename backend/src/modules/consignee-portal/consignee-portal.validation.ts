import { Validator } from '../../validation/validator';
import { RECEIPT_OUTCOMES, type ReceiptOutcome } from '../../constants/portal.constants';

/**
 * The consignee's receipt. Received date and time defaults to now; quantities are optional for a full receipt.
 * How the numbers must fit the outcome is checked against the shipped packages in receipt.service.ts;
 * a rejection needs a reason.
 */
export interface ReceiptInput {
  outcome: ReceiptOutcome;
  receivedAt: Date;
  receivedQty: number | null;
  /** null = not given: worked out from the expected and received quantities. */
  shortQty: number | null;
  damagedQty: number;
  wrongQty: number;
  remarks: string | null;
  rejectReason: string | null;
  receiverName: string | null;
  receiverContact: string | null;
}

export function parseReceipt(body: Record<string, unknown>): ReceiptInput {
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
  const shortQty = opt('shortQty', 'units short');
  const damagedQty = opt('damagedQty', 'damaged units') ?? 0;
  const wrongQty = opt('wrongQty', 'wrong units') ?? 0;
  const receiverName = v.text('receiverName', 'who received it', { max: 80 });
  const receiverContact = v.text('receiverContact', "the receiver's phone or email", { max: 80 });
  const remarks = v.text('remarks', 'remarks', { max: 400 });
  const rejectReason = v.text('rejectReason', 'why you are rejecting it', {
    max: 400,
    required: outcome === 'REJECTED',
  });
  if (outcome === 'ACCEPTED_WITH_DISCREPANCY' && !remarks && !v.fields.remarks)
    v.fail('remarks', 'Describe the damage or the wrong goods.');
  v.done();
  return {
    outcome,
    receivedAt,
    receivedQty,
    shortQty,
    damagedQty,
    wrongQty,
    remarks,
    rejectReason,
    receiverName,
    receiverContact,
  };
}

export function parseReadiness(body: Record<string, unknown>) {
  const v = new Validator(body);
  const note = v.text('note', 'a note for the driver', { max: 200 });
  v.done();
  return { note };
}
