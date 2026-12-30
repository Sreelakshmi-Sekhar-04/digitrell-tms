import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import type { DriverCtx } from './driver.service';
import * as v from './driver.validation';
import * as expenses from './driver-expense.service';
import * as earnings from './driver-earnings.service';
import { readReceipt, sendFile } from './driver-file.service';

const ctxOf = (req: Request): DriverCtx => ({
  actorId: req.user!.id,
  name: req.user!.name,
  carrierId: req.user!.companyId,
  driverId: req.user!.driverId!,
  channel: 'APP',
});

export const earningsMonth = asyncHandler(async (req, res) => {
  res.json(await earnings.earnings(ctxOf(req), v.parseMonth(req.query.month)));
});
export const settlements = asyncHandler(async (req, res) => {
  res.json(await earnings.settlements(ctxOf(req)));
});
export const history = asyncHandler(async (req, res) => {
  const { from, to } = v.parseRange(req.query as Record<string, unknown>);
  res.json(await earnings.history(ctxOf(req), from, to));
});

export const tripExpenses = asyncHandler(async (req, res) => {
  res.json(await expenses.tripAccount(ctxOf(req), req.params.id));
});
export const allExpenses = asyncHandler(async (req, res) => {
  res.json(await expenses.listExpenses(ctxOf(req)));
});
/** multipart: receipt (photo or PDF, up to 5 MB, required), type, amount, note. */
export const addExpense = asyncHandler(async (req, res) => {
  const input = v.parseExpense(bodyOf(req));
  const receipt = v.readReceipt(req.file);
  res.status(201).json({ expense: await expenses.addExpense(ctxOf(req), req.params.id, input, receipt) });
});
export const withdrawExpense = asyncHandler(async (req, res) => {
  res.json(await expenses.withdrawExpense(ctxOf(req), req.params.id));
});
export const receipt = asyncHandler(async (req, res) => {
  const d = ctxOf(req);
  const f = await readReceipt(d.carrierId, req.params.id, d.driverId);
  sendFile(res, f);
});
