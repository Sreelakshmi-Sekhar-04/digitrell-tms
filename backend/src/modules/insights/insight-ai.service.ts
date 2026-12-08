import {
  answerQuestion,
  generateInsights,
  type AiAnswerResult,
  type AiInsightOf,
  type AiInsightsResult,
} from '../../lib/ai-insights';
import {
  buildAtRiskFacts,
  buildCarrierFacts,
  buildFacts,
  buildOverBudgetFacts,
  buildTodayFacts,
} from './insight-facts.service';
import { periodOf } from './insight.service';
import { shipperIntelligence } from './intelligence.service';

export type AiTarget = 'rate-cards' | 'scorecard' | 'reports' | 'pods' | 'approvals' | 'shipments' | 'none';
export type AiInsight = AiInsightOf<AiTarget>;
export type AiInsightsResponse = AiInsightsResult<AiTarget>;

const TARGETS: AiTarget[] = ['rate-cards', 'scorecard', 'reports', 'pods', 'approvals', 'shipments', 'none'];

const SYSTEM_PROMPT = `You write short insights for a shipper's logistics dashboard in India. The user message is a JSON object of figures that were calculated from the shipper's own trip records.

Rules:
- Use ONLY the numbers in the JSON. Never calculate new numbers, estimate, or round differently. Quote a figure exactly as it appears.
- Write at most 3 insights, most important first. If nothing is notable, return an empty list.
- Each title is one sentence of at most 90 characters. Each detail is at most 2 sentences.
- severity: "act" when the shipper should do something soon, "watch" when something is drifting the wrong way, "good" for a clearly positive change.
- Write rupees in Indian style with commas, for example ₹4,12,000. Do not use lakh or crore words.
- Choose action.target from: rate-cards, scorecard, reports, pods, approvals, shipments, none. action.label is a short button text.
- basis says what the insight rests on, for example "Based on 9 trips · 1–30 Nov".
- facts lists the exact figures you used, each as a label and a value copied from the JSON.
- Never suggest awarding, approving or paying anything automatically. Do not give advice beyond what the data shows.`;

export const QUESTIONS = [
  { id: 'today', label: 'Daily logistics summary' },
  { id: 'at-risk', label: 'Shipments at risk' },
  { id: 'over-budget', label: 'Freight spend and budget analysis' },
  { id: 'carriers', label: 'Carrier performance' },
] as const;
export type QuestionId = (typeof QUESTIONS)[number]['id'];
export const isQuestionId = (x: unknown): x is QuestionId => QUESTIONS.some((q) => q.id === x);

const FACTS: Record<QuestionId, (shipperId: string) => Promise<unknown>> = {
  today: buildTodayFacts,
  'at-risk': buildAtRiskFacts,
  // Spend report: totals, budget, contract vs spot, lanes and carriers, plus the weekly spend trend.
  'over-budget': async (id) => {
    const [over, d] = await Promise.all([buildOverBudgetFacts(id), shipperIntelligence(id, 'month', 'week')]);
    return {
      period: d.period.label,
      ...d.financial,
      overBudget: over,
      weeklySpend: d.trends.buckets.map((b) => ({ week: b.label, spend: b.spend })),
    };
  },
  // Carrier report: scorecard plus offer acceptance per carrier.
  carriers: async (id) => {
    const [card, d] = await Promise.all([buildCarrierFacts(id), shipperIntelligence(id, 'month', 'week')]);
    return { ...card, acceptance: d.operational.carrierAcceptance, onTimeChange: d.operational.carrierChanges };
  },
};

const ASK_PROMPT = `You answer one fixed question for a shipper's logistics team in India. The user message is JSON with the question and "figures" that were calculated from the shipper's own trip records.

Rules:
- Use ONLY the numbers in the figures. Never calculate new numbers, estimate, or round differently. Quote a figure exactly as it appears.
- answer: one short paragraph of at most 3 sentences. points: up to 5 short bullet points, most important first. Mention shipment numbers, lanes and carriers where the figures list them.
- If there is nothing to report, say so plainly in the answer and return an empty points list.
- facts: the exact figures you used, each as a label and a value copied from the figures. May be empty.
- Write rupees in Indian style with commas, for example ₹4,12,000. Do not use lakh or crore words.
- action.target is where the shipper should go next, from: ${TARGETS.join(', ')}. Use none if no page helps. action.label is a short button text.
- Never suggest awarding, approving or paying anything automatically. Do not give advice beyond what the figures show.`;

/** AI-worded answer to one of the fixed shipper questions. Never throws. */
export const askAi = (shipperId: string, questionId: QuestionId): Promise<AiAnswerResult<AiTarget>> =>
  answerQuestion({
    cacheKey: `shipper:${shipperId}`,
    questionId,
    question: QUESTIONS.find((q) => q.id === questionId)!.label,
    facts: () => FACTS[questionId](shipperId),
    systemPrompt: ASK_PROMPT,
    targets: TARGETS,
  });

/** AI-written wording over figures our code computed. Never throws; never changes any record. */
export const aiInsights = (shipperId: string, refresh = false): Promise<AiInsightsResponse> =>
  generateInsights({
    cacheKey: `shipper:${shipperId}`,
    facts: () => buildFacts(shipperId),
    systemPrompt: SYSTEM_PROMPT,
    targets: TARGETS,
    periodLabel: periodOf('month').label,
    refresh,
  });
