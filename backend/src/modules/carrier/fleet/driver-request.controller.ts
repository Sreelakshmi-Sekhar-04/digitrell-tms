import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import * as driverService from './driver.service';
import * as leaveService from './leave.service';
import * as expenseService from '../execution/driver-expense.service';
import { readReceipt, readLicence, sendFile } from '../../driver/driver-file.service';
import { parseAllowance, parseDecision } from './fleet.validation';

/** What drivers ask for from the app: expenses, leave, trip pay. Everything is scoped to the carrier's own company. */

export const setAllowance = asyncHandler(async (req, res) => {
  const amount = parseAllowance(bodyOf(req));
  res.json({ driver: await driverService.setAllowance(companyOf(req), actorOf(req).id, req.params.id, amount) });
});

export const listExpenses = asyncHandler(async (req, res) => {
  res.json(await expenseService.listDriverExpenses(companyOf(req), req.query.status as string | undefined));
});
export const decideExpense = asyncHandler(async (req, res) => {
  const { approve, reason } = parseDecision(bodyOf(req));
  res.json({ ok: true, ...(await expenseService.decideExpense(req.params.id, companyOf(req), actorOf(req), approve, reason)) });
});
export const expenseReceipt = asyncHandler(async (req, res) => {
  const f = await readReceipt(companyOf(req), req.params.id);
  sendFile(res, f);
});

export const listLeaves = asyncHandler(async (req, res) => {
  res.json(await leaveService.listRequests(companyOf(req), req.query.status as string | undefined));
});
export const decideLeave = asyncHandler(async (req, res) => {
  const { approve, reason, force } = parseDecision(bodyOf(req));
  res.json({ ok: true, ...(await leaveService.decideRequest(companyOf(req), actorOf(req).id, req.params.id, approve, reason, force)) });
});

export const licenceFile = asyncHandler(async (req, res) => {
  await driverService.loadDriver(req.params.id, companyOf(req));
  const f = await readLicence(companyOf(req), req.params.id);
  sendFile(res, f);
});
