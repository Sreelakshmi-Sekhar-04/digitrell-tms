import { asyncHandler } from '../../utils/async-handler';
import { companyOf, userOf } from '../../utils/request.utils';
import { badRequest } from '../../errors/http-error';
import { askCarrierReason, RATE_REQUEST_KINDS, remindCarrier, requestRates, type RateRequestKind } from './insight-actions.service';
import { aiInsights, askAi, isQuestionId, QUESTIONS } from './insight-ai.service';
import { sendCsv } from './csv.utils';
import * as insightService from './insight.service';
import * as homeService from './home.service';
import { carrierScorecard } from './scorecard.service';
import { shipperIntelligence } from './intelligence.service';
import { granularityOf, isIntelligencePeriod } from './intelligence.utils';

const periodOf = (query: Record<string, unknown>) => String(query.period ?? 'month');

/** Home: live counts, decisions, shipment exceptions and recent activity (each section fails on its own). */
export const home = asyncHandler(async (req, res) => {
  res.json(await homeService.home(companyOf(req)));
});

export const dashboard = asyncHandler(async (req, res) => {
  res.json(await insightService.dashboard(companyOf(req), insightService.monthOffsetOf(req.query.month)));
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

export const aiAskHandler = asyncHandler(async (req, res) => {
  const questionId = req.body?.questionId;
  if (!isQuestionId(questionId)) {
    res.status(400).json({ message: `questionId must be one of: ${QUESTIONS.map((q) => q.id).join(', ')}` });
    return;
  }
  res.json(await askAi(companyOf(req), questionId));
});

export const aiInsightsHandler = asyncHandler(async (req, res) => {
  const refresh = ['1', 'true'].includes(String(req.query.refresh ?? ''));
  res.json(await aiInsights(companyOf(req), refresh));
});

/** AI insights page figures: KPIs, operations, money and trends for a period. */
export const intelligence = asyncHandler(async (req, res) => {
  const period = isIntelligencePeriod(req.query.period) ? req.query.period : 'month';
  res.json(await shipperIntelligence(companyOf(req), period, granularityOf(req.query.granularity)));
});

/** "Remind carrier" from an insight (bell notification + audit; no status or money change). */
export const remindCarrierHandler = asyncHandler(async (req, res) => {
  const { id, name } = userOf(req);
  res.json(await remindCarrier(companyOf(req), req.params.tripId!, { id, name }));
});

/** "Ask for a rate card renewal / rate review / contract rates" from an insight (bell notification + audit). */
export const rateRequestHandler = asyncHandler(async (req, res) => {
  const kind = req.body?.kind as RateRequestKind;
  if (!RATE_REQUEST_KINDS.includes(kind)) throw badRequest('kind must be RENEWAL, REVIEW or CONTRACT.');
  const { id, name } = userOf(req);
  res.json(await requestRates(companyOf(req), req.params.carrierId!, kind, { id, name }));
});

/** "Ask carrier for a reason" from an insight (bell notification + audit; one per shipment per 6 hours). */
export const askReasonHandler = asyncHandler(async (req, res) => {
  const { id, name } = userOf(req);
  res.json(await askCarrierReason(companyOf(req), req.params.tripId!, { id, name }));
});
