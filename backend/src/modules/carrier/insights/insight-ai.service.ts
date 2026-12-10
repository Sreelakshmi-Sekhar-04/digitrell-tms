import {
  answerQuestion,
  generateInsights,
  type AiAnswerResult,
  type AiInsightOf,
  type AiInsightsResult,
} from '../../../lib/ai-insights';
import { periodOf } from '../../insights/insight.service';
import { buildCarrierFacts, buildIdleTruckFacts, buildMoneyFacts, buildTodayFacts } from './insight-facts.service';
import { carrierIntelligence } from './intelligence.service';

export type CarrierAiTarget = 'quotes' | 'rates' | 'fleet' | 'documents' | 'pods' | 'invoices' | 'shipments' | 'none';
export type CarrierAiInsight = AiInsightOf<CarrierAiTarget>;
export type CarrierAiInsightsResponse = AiInsightsResult<CarrierAiTarget>;

const TARGETS: CarrierAiTarget[] = ['quotes', 'rates', 'fleet', 'documents', 'pods', 'invoices', 'shipments', 'none'];

const SYSTEM_PROMPT = `You write short insights for a trucking company's (carrier's) dashboard in India. The user message is a JSON object of figures that were calculated from the carrier's own quotes, trips, fleet and invoices. The goal is to help them win more loads, use their trucks, and get paid faster.

Rules:
- Use ONLY the numbers in the JSON. Never calculate new numbers, estimate, or round differently. Quote a figure exactly as it appears.
- Write at most 3 insights, most important first. If nothing is notable, return an empty list.
- Each title is one sentence of at most 90 characters. Each detail is at most 2 sentences.
- severity: "act" when the carrier should do something soon, "watch" when something is drifting the wrong way, "good" for a clearly positive change.
- Write rupees in Indian style with commas, for example ₹4,12,000. Do not use lakh or crore words.
- Choose action.target from: quotes, rates, fleet, documents, pods, invoices, shipments, none. action.label is a short button text.
- basis says what the insight rests on, for example "Based on 14 quotes · last 30 days".
- facts lists the exact figures you used, each as a label and a value copied from the JSON.
- Never suggest a specific price or amount to quote. On pricing you may only state what the data shows, for example that lost quotes were X% above won quotes on a lane.
- Never mention other carriers, competitors, who won a load, or the shipper's budget. Never suggest accepting, sending or paying anything automatically. Do not give advice beyond what the data shows.`;

/** AI-written wording over figures our code computed from this carrier's own records. Never throws. */
export const carrierAiInsights = (carrierId: string, refresh = false): Promise<CarrierAiInsightsResponse> =>
  generateInsights({
    cacheKey: `carrier:${carrierId}`,
    facts: () => buildCarrierFacts(carrierId),
    systemPrompt: SYSTEM_PROMPT,
    targets: TARGETS,
    periodLabel: periodOf('month').label,
    refresh,
  });

export const CARRIER_QUESTIONS = [
  { id: 'today', label: 'Daily trip operations' },
  { id: 'fleet', label: 'Fleet utilisation' },
  { id: 'revenue', label: 'Revenue and financial summary' },
  { id: 'compliance', label: 'Fleet compliance and expiring documents' },
] as const;
export type CarrierQuestionId = (typeof CARRIER_QUESTIONS)[number]['id'];
export const isCarrierQuestionId = (x: unknown): x is CarrierQuestionId => CARRIER_QUESTIONS.some((q) => q.id === x);

const FACTS: Record<CarrierQuestionId, (carrierId: string) => Promise<unknown>> = {
  today: buildTodayFacts,
  // Fleet: trucks on trip, available, idle, blocked, utilisation now and per week, drivers.
  fleet: async (id) => {
    const [legacy, d] = await Promise.all([buildIdleTruckFacts(id), carrierIntelligence(id, 'month', 'week')]);
    const o = d.operational;
    return {
      period: d.period.label,
      fleet: o.fleet,
      drivers: o.drivers,
      idleDetail: legacy,
      weeklyUtilisationPct: d.trends.buckets.map((b) => ({ week: b.label, utilisationPct: b.utilisationPct })),
    };
  },
  // Money: agreed revenue, per trip, by lane, invoices, overdue, advances and recorded expenses.
  revenue: async (id) => {
    const [money, d] = await Promise.all([buildMoneyFacts(id), carrierIntelligence(id, 'month', 'week')]);
    return {
      period: d.period.label,
      ...d.financial,
      settlements: d.operational.settlements,
      podsMissing: money.deliveredWithoutPod,
    };
  },
  // Compliance: truck documents expired or due within 30 days, blocked trucks, driver licences.
  compliance: async (id) => {
    const d = await carrierIntelligence(id, 'month', 'week');
    return {
      documents: d.operational.documents,
      blockedTrucks: d.operational.fleet.blockedByDocuments,
      activeTrucks: d.operational.fleet.trucks,
    };
  },
};

const ASK_PROMPT = `You answer one fixed question for a trucking company (carrier) in India. The user message is JSON with the question and "figures" that were calculated from the carrier's own quotes, trips, fleet and invoices.

Rules:
- Use ONLY the numbers in the figures. Never calculate new numbers, estimate, or round differently. Quote a figure exactly as it appears.
- answer: one short paragraph of at most 3 sentences. points: up to 5 short bullet points, most important first. Mention lanes and truck registration numbers where the figures list them.
- If there is nothing to report, say so plainly in the answer and return an empty points list.
- facts: the exact figures you used, each as a label and a value copied from the figures. May be empty.
- Write rupees in Indian style with commas, for example ₹4,12,000. Do not use lakh or crore words.
- action.target is where the carrier should go next, from: ${TARGETS.join(', ')}. Use none if no page helps. action.label is a short button text.
- Never suggest a specific price or amount to quote. On pricing you may only state what the figures show, for example that lost quotes were X% above won quotes on a lane.
- Never mention other carriers, competitors, who won a load, or the shipper's budget. Never suggest accepting, sending or paying anything automatically. Do not give advice beyond what the figures show.`;

/** AI-worded answer to one of the fixed carrier questions. Never throws. */
export const carrierAsk = (
  carrierId: string,
  questionId: CarrierQuestionId,
): Promise<AiAnswerResult<CarrierAiTarget>> =>
  answerQuestion({
    cacheKey: `carrier:${carrierId}`,
    questionId,
    question: CARRIER_QUESTIONS.find((q) => q.id === questionId)!.label,
    facts: () => FACTS[questionId](carrierId),
    systemPrompt: ASK_PROMPT,
    targets: TARGETS,
  });
