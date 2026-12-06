import { asyncHandler } from '../../../utils/async-handler';
import { companyOf } from '../../../utils/request.utils';
import { carrierAiInsights, carrierAsk, CARRIER_QUESTIONS, isCarrierQuestionId } from './insight-ai.service';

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
