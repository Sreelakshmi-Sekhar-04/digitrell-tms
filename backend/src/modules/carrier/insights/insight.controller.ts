import { asyncHandler } from '../../../utils/async-handler';
import { companyOf } from '../../../utils/request.utils';
import { carrierAiInsights, carrierAsk, CARRIER_QUESTIONS, isCarrierQuestionId } from './insight-ai.service';
import { carrierIntelligence } from './intelligence.service';
import { overdueInvoices } from './insight-items.service';
import { granularityOf, isIntelligencePeriod } from '../../insights/intelligence.utils';

export const aiInsightsHandler = asyncHandler(async (req, res) => {
  const refresh = ['1', 'true'].includes(String(req.query.refresh ?? ''));
  res.json(await carrierAiInsights(companyOf(req), refresh));
});

export const aiAskHandler = asyncHandler(async (req, res) => {
  const questionId = req.body?.questionId;
  if (!isCarrierQuestionId(questionId)) {
    res.status(400).json({ message: `questionId must be one of: ${CARRIER_QUESTIONS.map((q) => q.id).join(', ')}` });
    return;
  }
  res.json(await carrierAsk(companyOf(req), questionId));
});

/** AI insights page figures for this carrier: KPIs, operations, money and trends for a period. */
export const intelligence = asyncHandler(async (req, res) => {
  const period = isIntelligencePeriod(req.query.period) ? req.query.period : 'month';
  res.json(await carrierIntelligence(companyOf(req), period, granularityOf(req.query.granularity)));
});

/** Overdue invoices behind the OVERDUE_INVOICES insight (own company only; read only). */
export const overdueInvoicesHandler = asyncHandler(async (req, res) => {
  res.json({ invoices: await overdueInvoices(companyOf(req)) });
});
