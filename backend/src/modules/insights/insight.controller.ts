import { asyncHandler } from '../../utils/async-handler';
import { companyOf } from '../../utils/request.utils';
import { sendCsv } from './csv.utils';
import * as insightService from './insight.service';
import { carrierScorecard } from './scorecard.service';

const periodOf = (query: Record<string, unknown>) => String(query.period ?? 'month');

export const dashboard = asyncHandler(async (req, res) => {
  res.json(await insightService.dashboard(companyOf(req)));
});

export const reports = asyncHandler(async (req, res) => {
  res.json(await insightService.report(companyOf(req), periodOf(req.query)));
});

export const scorecard = asyncHandler(async (req, res) => {
  res.json(await carrierScorecard(companyOf(req)));
});

export const tripsCsv = asyncHandler(async (req, res) => {
  const { filename, rows } = await insightService.tripsCsv(companyOf(req), periodOf(req.query));
  sendCsv(res, filename, rows);
});
