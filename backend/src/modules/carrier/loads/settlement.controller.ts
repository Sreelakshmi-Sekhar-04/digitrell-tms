import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { Validator } from '../../../validation/validator';
import { EXPENSE_TYPES } from '../../../constants/carrier.constants';
import * as settlement from '../execution/settlement.service';

/** The driver's account for a trip (carrier only). Rules live in settlement.service.ts. */

export const get = asyncHandler(async (req, res) => {
  res.json({ settlement: await settlement.getSettlement(req.params.id, companyOf(req)) });
});

export const addExpense = asyncHandler(async (req, res) => {
  const v = new Validator(bodyOf(req));
  const type = v.oneOf('type', 'what the expense was for', EXPENSE_TYPES);
  const amount = v.money('amount', 'the amount', { required: true });
  const note = v.text('note', 'the note', { max: 200 });
  v.done();
  res.status(201).json(await settlement.addExpense(req.params.id, companyOf(req), actorOf(req), { type: type!, amount: amount!, note }));
});

export const removeExpense = asyncHandler(async (req, res) => {
  const v = new Validator(bodyOf(req));
  const reason = v.text('reason', 'a reason', { max: 200 });
  v.done();
  res.json(await settlement.deleteExpense(req.params.id, companyOf(req), actorOf(req), reason));
});

export const overrideAllowance = asyncHandler(async (req, res) => {
  const v = new Validator(bodyOf(req));
  const raw = bodyOf(req).amount;
  const amount = raw === 0 || raw === '0' ? 0 : v.money('amount', 'the trip pay', { required: true });
  const reason = v.text('reason', 'a reason', { required: true, max: 200 });
  v.done();
  res.json(await settlement.overrideAllowance(req.params.id, companyOf(req), actorOf(req), amount ?? 0, reason!));
});

export const settle = asyncHandler(async (req, res) => {
  const v = new Validator(bodyOf(req));
  const mode = v.oneOf('mode', 'how the balance was paid', ['UPI', 'CASH'] as const, { required: false });
  const reference = v.text('reference', 'the reference', { max: 60 });
  const note = v.text('note', 'the note', { max: 200 });
  v.done();
  res.json(await settlement.settle(req.params.id, companyOf(req), actorOf(req), { mode, reference, note }));
});
