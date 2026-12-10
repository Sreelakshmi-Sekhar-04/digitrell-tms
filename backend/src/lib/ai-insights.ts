import OpenAI, { AzureOpenAI } from 'openai';

/** Shared AI-insights engine for the shipper and carrier sides: Azure OpenAI call, schema, number check, cache. */
export interface AiInsightOf<T extends string = string> {
  severity: 'act' | 'watch' | 'good';
  title: string;
  detail: string;
  action: { label: string; target: T };
  basis: string;
  facts: { label: string; value: string }[];
}
export interface AiInsightsResult<T extends string = string> {
  enabled: boolean;
  generatedAt: string | null;
  periodLabel: string;
  insights: AiInsightOf<T>[];
  error?: string;
}

export interface GenerateOptions<T extends string> {
  /** Includes the side, e.g. `shipper:<id>` or `carrier:<id>`, so one side never reads the other's cache. */
  cacheKey: string;
  /** Built only when the cache cannot answer. */
  facts: () => Promise<unknown>;
  systemPrompt: string;
  targets: readonly T[];
  periodLabel: string;
  refresh?: boolean;
}

const schemaFor = (targets: readonly string[]) => ({
  type: 'object',
  additionalProperties: false,
  required: ['insights'],
  properties: {
    insights: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'title', 'detail', 'action', 'basis', 'facts'],
        properties: {
          severity: { type: 'string', enum: ['act', 'watch', 'good'] },
          title: { type: 'string' },
          detail: { type: 'string' },
          action: {
            type: 'object',
            additionalProperties: false,
            required: ['label', 'target'],
            properties: { label: { type: 'string' }, target: { type: 'string', enum: [...targets] } },
          },
          basis: { type: 'string' },
          facts: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['label', 'value'],
              properties: { label: { type: 'string' }, value: { type: 'string' } },
            },
          },
        },
      },
    },
  },
});

const DAY = 24 * 3600_000;
const CACHE_MS = DAY;
const REFRESH_GAP_MS = 10 * 60_000;

/** In-memory cache per company and side. A table can replace this later so insights survive restarts. */
const cache = new Map<string, { at: Date; period: string; insights: AiInsightOf[] }>();
const lastRefresh = new Map<string, number>();

/** The Azure deployment to call: the reasoning one, else the routing one. */
const deployment = () => process.env.AZURE_OPENAI_DEPLOYMENT_REASONING || process.env.AZURE_OPENAI_DEPLOYMENT_ROUTING;

/** On only when every Azure OpenAI setting is present. */
const configured = () =>
  !!(
    process.env.AZURE_OPENAI_ENDPOINT &&
    process.env.AZURE_OPENAI_API_KEY &&
    process.env.AZURE_OPENAI_API_VERSION &&
    deployment()
  );

let client: AzureOpenAI | null = null;
const getClient = () =>
  (client ??= new AzureOpenAI({
    endpoint: process.env.AZURE_OPENAI_ENDPOINT,
    apiKey: process.env.AZURE_OPENAI_API_KEY,
    apiVersion: process.env.AZURE_OPENAI_API_VERSION,
    deployment: deployment(),
  }));

const num = (s: string) => Math.abs(parseFloat(s.replace(/,/g, '')));
const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/g;

/** Every number in the facts, plus its whole-number and one-decimal roundings. */
function allowedNumbers(facts: unknown) {
  const set = new Set<number>();
  for (const m of JSON.stringify(facts).match(NUMBER_RE) ?? []) {
    const n = num(m);
    if (Number.isNaN(n)) continue;
    set.add(n);
    set.add(Math.round(n));
    set.add(Math.round(n * 10) / 10);
  }
  return set;
}

const isYear = (n: number) => n >= 2020 && n <= 2035;

/** True when every number in the insight's text and figures is one we sent. */
function numbersOk(i: AiInsightOf, allowed: Set<number>) {
  const text = [i.title, i.detail, ...i.facts.map((f) => f.value)].join(' ');
  for (const m of text.match(NUMBER_RE) ?? []) {
    const n = num(m);
    if (Number.isNaN(n) || isYear(n)) continue;
    if (!allowed.has(n)) return false;
  }
  return true;
}

function shapeOk(x: unknown, targets: readonly string[]): x is AiInsightOf {
  const i = x as AiInsightOf;
  return (
    !!i &&
    ['act', 'watch', 'good'].includes(i.severity) &&
    typeof i.title === 'string' &&
    typeof i.detail === 'string' &&
    typeof i.basis === 'string' &&
    targets.includes(i.action?.target) &&
    typeof i.action?.label === 'string' &&
    Array.isArray(i.facts) &&
    i.facts.every((f) => typeof f?.label === 'string' && typeof f?.value === 'string')
  );
}

async function generate(facts: unknown, systemPrompt: string, targets: readonly string[]): Promise<AiInsightOf[]> {
  const response = await getClient().chat.completions.create({
    model: deployment()!,
    max_completion_tokens: 16000,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'insights', strict: true, schema: schemaFor(targets) },
    },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify(facts) },
    ],
  });
  const choice = response.choices[0];
  if (!choice) throw new Error('AI returned no choices');
  if (choice.finish_reason === 'length' || choice.finish_reason === 'content_filter') {
    throw new Error(`AI stopped: ${choice.finish_reason}`);
  }
  if (choice.message.refusal) throw new Error('AI refused');
  const text = choice.message.content;
  if (!text) throw new Error('AI returned no text');
  const parsed = JSON.parse(text) as { insights?: unknown };
  if (!Array.isArray(parsed.insights)) throw new Error('AI returned an unexpected shape');
  const allowed = allowedNumbers(facts);
  return parsed.insights
    .filter((i): i is AiInsightOf => shapeOk(i, targets))
    .filter((i) => numbersOk(i, allowed))
    .slice(0, 3);
}

/** Logs the failure without any user data. */
function logAiError(err: unknown) {
  if (err instanceof OpenAI.RateLimitError) console.error('[ai-insights] rate limited');
  else if (err instanceof OpenAI.AuthenticationError)
    console.error('[ai-insights] authentication failed, check the Azure OpenAI key');
  else if (err instanceof OpenAI.NotFoundError)
    console.error('[ai-insights] not found, check the endpoint and deployment name');
  else if (err instanceof OpenAI.APIError) console.error(`[ai-insights] API error ${err.status ?? ''}`);
  else console.error('[ai-insights] failed:', err instanceof Error ? err.message : 'unknown');
}

/** A fixed-question answer: one paragraph, bullet points, the figures used and an optional action. */
export interface AiAnswerOf<T extends string = string> {
  answer: string;
  points: string[];
  facts: { label: string; value: string }[];
  action: { label: string; target: T };
}
export interface AiAnswerResult<T extends string = string> {
  enabled: boolean;
  generatedAt: string | null;
  answer: AiAnswerOf<T> | null;
  error?: string;
}

export interface AnswerOptions<T extends string> {
  /** Includes the side and company, e.g. `shipper:<id>`; the question id is added here. */
  cacheKey: string;
  /** The fixed question's id and its text. */
  questionId: string;
  question: string;
  facts: () => Promise<unknown>;
  systemPrompt: string;
  targets: readonly T[];
}

const answerSchemaFor = (targets: readonly string[]) => ({
  type: 'object',
  additionalProperties: false,
  required: ['answer', 'points', 'facts', 'action'],
  properties: {
    answer: { type: 'string' },
    points: { type: 'array', items: { type: 'string' } },
    facts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'value'],
        properties: { label: { type: 'string' }, value: { type: 'string' } },
      },
    },
    action: {
      type: 'object',
      additionalProperties: false,
      required: ['label', 'target'],
      properties: { label: { type: 'string' }, target: { type: 'string', enum: [...targets] } },
    },
  },
});

const textOk = (s: string, allowed: Set<number>) => {
  for (const m of s.match(NUMBER_RE) ?? []) {
    const n = num(m);
    if (Number.isNaN(n) || isYear(n)) continue;
    if (!allowed.has(n)) return false;
  }
  return true;
};

const ANSWER_CACHE_MS = 10 * 60_000;
const answerCache = new Map<string, { at: Date; answer: AiAnswerOf }>();

async function generateAnswer(question: string, facts: unknown, systemPrompt: string, targets: readonly string[]) {
  const response = await getClient().chat.completions.create({
    model: deployment()!,
    max_completion_tokens: 16000,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'answer', strict: true, schema: answerSchemaFor(targets) },
    },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify({ question, figures: facts }) },
    ],
  });
  const choice = response.choices[0];
  if (!choice) throw new Error('AI returned no choices');
  if (choice.finish_reason === 'length' || choice.finish_reason === 'content_filter') {
    throw new Error(`AI stopped: ${choice.finish_reason}`);
  }
  if (choice.message.refusal) throw new Error('AI refused');
  if (!choice.message.content) throw new Error('AI returned no text');
  const a = JSON.parse(choice.message.content) as AiAnswerOf;
  const ok =
    typeof a?.answer === 'string' &&
    Array.isArray(a.points) &&
    a.points.every((p) => typeof p === 'string') &&
    Array.isArray(a.facts) &&
    a.facts.every((f) => typeof f?.label === 'string' && typeof f?.value === 'string') &&
    typeof a.action?.label === 'string' &&
    targets.includes(a.action?.target);
  if (!ok) throw new Error('AI returned an unexpected shape');
  const allowed = allowedNumbers(facts);
  // Drop only the points and figures that carry an unknown number; the paragraph itself must be clean.
  if (!textOk(a.answer, allowed)) throw new Error('AI answer used a number we did not send');
  return {
    ...a,
    points: a.points.filter((p) => textOk(p, allowed)).slice(0, 5),
    facts: a.facts.filter((f) => textOk(f.value, allowed)),
  };
}

/** AI-worded answer to one fixed question over figures our code computed. Never throws; never changes any record. */
export async function answerQuestion<T extends string>(o: AnswerOptions<T>): Promise<AiAnswerResult<T>> {
  if (!configured()) return { enabled: false, generatedAt: null, answer: null };
  const key = `${o.cacheKey}:${o.questionId}`;
  const hit = answerCache.get(key);
  if (hit && Date.now() - hit.at.getTime() < ANSWER_CACHE_MS) {
    return { enabled: true, generatedAt: hit.at.toISOString(), answer: hit.answer as AiAnswerOf<T> };
  }
  try {
    const facts = await o.facts();
    // One retry: a reply can fail the number check or come back malformed; a second try usually passes.
    const answer = await generateAnswer(o.question, facts, o.systemPrompt, o.targets).catch((err) => {
      logAiError(err);
      return generateAnswer(o.question, facts, o.systemPrompt, o.targets);
    });
    const at = new Date();
    answerCache.set(key, { at, answer });
    return { enabled: true, generatedAt: at.toISOString(), answer: answer as AiAnswerOf<T> };
  } catch (err) {
    logAiError(err);
    return { enabled: true, generatedAt: null, answer: null, error: 'The AI could not answer right now.' };
  }
}

/** AI-written wording over figures our code computed. Never throws; never changes any record. */
export async function generateInsights<T extends string>(o: GenerateOptions<T>): Promise<AiInsightsResult<T>> {
  const { cacheKey, periodLabel } = o;
  if (!configured()) return { enabled: false, generatedAt: null, periodLabel, insights: [] };

  const hit = cache.get(cacheKey);
  const fresh = hit && hit.period === periodLabel && Date.now() - hit.at.getTime() < CACHE_MS;
  const canRefresh = Date.now() - (lastRefresh.get(cacheKey) ?? 0) >= REFRESH_GAP_MS;
  if (fresh && !(o.refresh && canRefresh)) {
    return {
      enabled: true,
      generatedAt: hit.at.toISOString(),
      periodLabel,
      insights: hit.insights as AiInsightOf<T>[],
    };
  }

  if (o.refresh) lastRefresh.set(cacheKey, Date.now());
  try {
    const insights = await generate(await o.facts(), o.systemPrompt, o.targets);
    const at = new Date();
    cache.set(cacheKey, { at, period: periodLabel, insights });
    return { enabled: true, generatedAt: at.toISOString(), periodLabel, insights: insights as AiInsightOf<T>[] };
  } catch (err) {
    logAiError(err);
    return {
      enabled: true,
      generatedAt: null,
      periodLabel,
      insights: [],
      error: 'AI insights are unavailable right now.',
    };
  }
}

/* ------------------------------------------------------------------------------------------------
 * Wording for detected insights. Our detectors decide WHAT is flagged and compute every figure; the AI
 * only rewrites the text fields. Each item is checked on its own: any number not in that item's figures
 * rejects the AI text for that item, and our template text is kept instead.
 * ---------------------------------------------------------------------------------------------- */

export interface WordingInput {
  code: string;
  /** Everything the AI may quote: main metric, comparison and supporting figures. */
  figures: unknown;
  /** Our template text, used as-is when the AI is off or its text fails a check. */
  draft: {
    title: string;
    whatHappened: string;
    whyItMatters: string;
    recommendation: string;
    rootCause: string | null;
  };
}
export type Wording = WordingInput['draft'];

const wordingSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'title', 'whatHappened', 'whyItMatters', 'recommendation', 'rootCause'],
        properties: {
          code: { type: 'string' },
          title: { type: 'string' },
          whatHappened: { type: 'string' },
          whyItMatters: { type: 'string' },
          recommendation: { type: 'string' },
          rootCause: { type: 'string' },
        },
      },
    },
  },
};

/** True when AI wording can be requested at all. */
export const aiConfigured = () => configured();

/** AI-polished wording per item, falling back to the draft item by item. Never throws. */
export async function wordInsights(
  items: WordingInput[],
  systemPrompt: string,
): Promise<Map<string, { wording: Wording; ai: boolean }>> {
  const out = new Map(items.map((i) => [i.code, { wording: i.draft, ai: false }]));
  if (!items.length || !configured()) return out;
  try {
    const response = await getClient().chat.completions.create({
      model: deployment()!,
      max_completion_tokens: 8000,
      response_format: { type: 'json_schema', json_schema: { name: 'wording', strict: true, schema: wordingSchema } },
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: JSON.stringify(items.map((i) => ({ code: i.code, figures: i.figures, draft: i.draft }))),
        },
      ],
    });
    const choice = response.choices[0];
    if (!choice?.message.content || choice.finish_reason === 'length' || choice.message.refusal)
      throw new Error('AI gave no usable wording');
    const parsed = JSON.parse(choice.message.content) as { items?: Record<string, unknown>[] };
    for (const w of parsed.items ?? []) {
      const src = items.find((i) => i.code === w.code);
      if (!src) continue;
      const fields = ['title', 'whatHappened', 'whyItMatters', 'recommendation', 'rootCause'] as const;
      if (!fields.every((f) => typeof w[f] === 'string')) continue;
      const allowed = allowedNumbers({ figures: src.figures, draft: src.draft });
      const text = fields.map((f) => w[f] as string);
      if (!text.every((t) => textOk(t, allowed))) continue;
      if (!(w.title as string).trim() || !(w.recommendation as string).trim()) continue;
      out.set(src.code, {
        ai: true,
        wording: {
          title: (w.title as string).slice(0, 120),
          whatHappened: w.whatHappened as string,
          whyItMatters: w.whyItMatters as string,
          recommendation: w.recommendation as string,
          // A root cause only where our detector found one in the data; the AI may not add one.
          rootCause: src.draft.rootCause ? (w.rootCause as string) || src.draft.rootCause : null,
        },
      });
    }
  } catch (err) {
    logAiError(err);
  }
  return out;
}
