import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import {
  carrierAddExpense,
  carrierExpenses,
  deleteExpense,
  readReceipt,
  reviewExpense,
  sendReceipt,
} from '../execution/expense.service';
import { parseExpense, parseExpenseReview } from './expense.validation';
import * as loadService from './load.service';

export const list = asyncHandler(async (req, res) => {
  res.json(await carrierExpenses(req.params.id, companyOf(req)));
});

export const add = asyncHandler(async (req, res) => {
  const input = parseExpense(bodyOf(req));
  const canReview = !!req.user?.permissions.includes('expense.review');
  res
    .status(201)
    .json(
      await carrierAddExpense(req.params.id, companyOf(req), actorOf(req), input, readReceipt(req.file), canReview),
    );
});

export const approve = asyncHandler(async (req, res) => {
  res.json(await reviewExpense(req.params.expenseId, companyOf(req), actorOf(req), true, null));
});

export const reject = asyncHandler(async (req, res) => {
  const { reason } = parseExpenseReview(bodyOf(req));
  res.json(await reviewExpense(req.params.expenseId, companyOf(req), actorOf(req), false, reason));
});

export const remove = asyncHandler(async (req, res) => {
  const canReview = !!req.user?.permissions.includes('expense.review');
  res.json(await deleteExpense(req.params.expenseId, companyOf(req), actorOf(req), canReview));
});

export const receipt = asyncHandler(async (req, res) => {
  await loadService.loadFor(req.params.id, companyOf(req));
  await sendReceipt(res, req.params.id, req.params.expenseId);
});
