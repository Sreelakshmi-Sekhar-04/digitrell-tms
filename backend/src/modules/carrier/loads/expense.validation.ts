import { EXPENSE_TYPES } from '../../../constants/lr.constants';
import { Validator } from '../../../validation/validator';

/** A trip expense (driver app or carrier desk). Currency is always INR; the date cannot be in the future. */
export function parseExpense(body: Record<string, unknown>) {
  const v = new Validator(body);
  const type = v.oneOf('type', 'the expense category', EXPENSE_TYPES);
  const amount = v.money('amount', 'the amount', { required: true });
  if (body.currency && String(body.currency).toUpperCase() !== 'INR') v.fail('currency', 'Only INR is supported.');
  const date = v.date('expenseDate', 'the expense date', { required: true });
  if (date && date.getTime() > Date.now() + 24 * 3600 * 1000) v.fail('expenseDate', 'The date cannot be in the future.');
  const remarks = v.text('remarks', 'remarks', { max: 200 });
  v.done();
  return { type: type!, amount: amount!, expenseDate: date!, remarks };
}

export function parseExpenseReview(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'the reason', { max: 200 });
  v.done();
  return { reason };
}
