import type { AssistantMessage, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { istDateTime, istToday } from '../../utils/date.utils';
import { HttpError, notFound } from '../../errors/http-error';
import {
  CONVERSATION_LIST_LIMIT,
  type MessageRole,
  MAX_HISTORY_MESSAGES,
  MAX_HISTORY_TOOL_CHARS,
  MAX_TOOL_ROUNDS,
  MODEL_ERROR_MESSAGE,
  TITLE_LENGTH,
  toolLabel,
} from './assistant.constants';
import { toConversationView, toMessageView } from './assistant.mapper';
import type { ChatMessage, ChatModel, ToolCall } from './llm/chat-model';
import { AzureOpenAiModel } from './llm/azure-openai.model';
import { FakeChatModel } from './llm/fake.model';
import { toActionView } from './assistant.actions';
import type { ActionView, ToolContext } from './assistant.types';
import { checkUsage } from './assistant.limits';
import { specsFor, toolsetFor } from './assistant.toolsets';
import { bookingReadyLine, cardSuggestions, detectLang, replyLanguage, type Lang } from './assistant.lang';
import { runTool } from './tools/run-tool';
import { VOICE_PROMPT } from './assistant.voice';
import { fallbackBookingArgs, openBookingNote } from './assistant.booking';
import { routeFromUserText } from './assistant.route';
import { FORM_PROMPT, type FormView } from './assistant.forms';
import { SUGGESTIONS_PROMPT, SuggestionStreamFilter, dropCardSuggestions, splitSuggestions } from './assistant.suggestions';

let azure: ChatModel | null = null;

/** The form keys a booking needs; when all are known the server prepares it directly. */
const BOOKING_KEYS = ['pickup', 'drop', 'material', 'pickupAt', 'weight', 'weightUnit'];
const cardWordingPrompt = (lang: Lang) =>
  `An action card was just prepared for the user (see the tool result). Reply in ${replyLanguage(lang)}, whatever language earlier messages used. Write like a friendly logistics coordinator on WhatsApp, in first person, a short paragraph (a few sentences, plain text): say what you set up, explain why with the specifics on the card (the suggested truck and its reason, the carriers and contract rates or how many will be asked, where the package count came from), using ONLY facts that appear in the tool result and never inventing any. If a carrier in the result has warning true, mention it naturally (for example: Heads up, NorthStar was late for pickup on your last two trips, you can untick them on the card), using only its note. Then ask them to check the card, untick any carrier they do not want, and press the button, or say what to change. Never say it is done.`;

/** The model to use: the fake in tests, Azure otherwise, or a 503 when Azure is not set up. */
function chatModel(): ChatModel {
  if (env.assistantFakeModel) return new FakeChatModel();
  const { endpoint, apiKey, deployment } = env.azureOpenAi;
  if (!endpoint || !apiKey || !deployment) {
    throw new HttpError(503, 'ASSISTANT_NOT_CONFIGURED', 'The assistant is not set up on this server yet.');
  }
  return (azure ??= new AzureOpenAiModel());
}

function toChatMessage(m: AssistantMessage): ChatMessage {
  if (m.role === 'tool')
    return { role: 'tool', content: m.content.length > MAX_HISTORY_TOOL_CHARS ? `${m.content.slice(0, MAX_HISTORY_TOOL_CHARS)}...` : m.content, toolCallId: m.toolCallId ?? '', toolName: m.toolName ?? '' };
  if (m.role === 'assistant') {
    const calls = (m.toolCalls as ToolCall[] | null) ?? [];
    return { role: 'assistant', content: m.content, ...(calls.length ? { toolCalls: calls } : {}) };
  }
  return { role: 'user', content: m.content };
}

/** The last messages of a conversation, starting at a user message so tool calls are never cut from their results. */
async function loadHistory(conversationId: string): Promise<ChatMessage[]> {
  const rows = await prisma.assistantMessage.findMany({
    where: { conversationId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MAX_HISTORY_MESSAGES,
  });
  const ordered = rows.reverse();
  const firstUser = ordered.findIndex((m) => m.role === 'user');
  return firstUser < 0 ? [] : ordered.slice(firstUser).map(toChatMessage);
}

/** A conversation is only visible to its own user and company. */
async function ownConversation(ctx: ToolContext, id: string) {
  const c = await prisma.assistantConversation.findFirst({
    where: { id, companyId: ctx.companyId, userId: ctx.user.id },
  });
  if (!c) throw notFound('That conversation no longer exists.');
  return c;
}

type NewMessage = Omit<Prisma.AssistantMessageUncheckedCreateInput, 'conversationId'>;

/** What a streaming caller wants to hear about while a turn runs. */
export interface TurnSink {
  tool(name: string, label: string): void;
  /** A prepared action (card) the user can confirm. */
  action?(action: ActionView): void;
  delta(text: string): void;
  /** The model service is busy and the call is being retried (event "status"). */
  status?(text: string): void;
  /** True once the client has gone: no further model calls are made. */
  closed(): boolean;
  signal?: AbortSignal;
}

export interface TurnResult {
  conversationId: string;
  reply: string;
  /** 0-4 clickable next user messages; live response only (not stored). */
  suggestions: string[];
  /** An inline form to fill in (request_details); live response only (not stored). */
  form: FormView | null;
  toolsUsed: string[];
  trips: { number: string; id: string; href: string }[];
  action: ActionView | null;
}

/**
 * Checks limits and opens (or finds) the conversation. Everything that can fail with a plain HTTP error
 * happens here, so a streaming endpoint can still answer with JSON before it sends any event.
 */
export async function startTurn(ctx: ToolContext, input: { conversationId: string | null; message: string; source?: 'voice'}) {
  const model = chatModel();
  checkUsage(ctx.user.id);
  const conversation = input.conversationId
    ? await ownConversation(ctx, input.conversationId)
    : await prisma.assistantConversation.create({
        data: { companyId: ctx.companyId, userId: ctx.user.id, title: input.message.slice(0, TITLE_LENGTH) },
      });
  return {
    conversationId: conversation.id,
    run: (sink?: TurnSink) => runTurn(ctx, model, conversation.id, input.message, sink, input.source),
  };
}

export async function sendMessage(ctx: ToolContext, input: { conversationId: string | null; message: string; source?: 'voice' }) {
  return (await startTurn(ctx, input)).run();
}

async function runTurn(
  baseCtx: ToolContext,
  model: ChatModel,
  conversationId: string,
  message: string,
  sink?: TurnSink,
  source?: 'voice',
): Promise<TurnResult> {
  const toolset = toolsetFor(baseCtx.user.companyType);
  const trips = new Map<string, string>();
  const prepared: { action: ActionView | null } = { action: null };
  const shown: { form: FormView | null; lead?: string } = { form: null };
  const ctx: ToolContext = { ...baseCtx, trips, conversationId, prepared, shown };
  let lastAssistantId = '';
  let autoCard = false;
  const lang = detectLang(message);
  const save = (m: NewMessage) => prisma.assistantMessage.create({ data: { ...m, conversationId } });

  const history = await loadHistory(conversationId);
  await save({ role: 'user', content: message });
  ctx.lastUserText = message;
  ctx.userText = [...history.filter((m) => m.role === 'user').map((m) => m.content), message].join('\n');
  // One system message (fewer tokens than several); today's date changes daily so it is added per turn.
  const system = [
    toolset.systemPrompt,
    FORM_PROMPT,
    SUGGESTIONS_PROMPT,
    `Now in India: ${istDateTime(new Date())} (${istWeekday()}). Today's date is ${istToday()}.`,
    ...(source === 'voice' ? [VOICE_PROMPT] : []),
  ].join('\n\n');
  const messages: ChatMessage[] = [{ role: 'system', content: system }, ...history, { role: 'user', content: message }];
  const turnStart = messages.length - 1;
  // Only the tools this message can need (booking, lookups, ...); all of them when unsure.
  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant');
  const openNote = baseCtx.user.companyType === 'SHIPPER' ? openBookingNote(lastAssistant?.content) : undefined;
  const specs = specsFor(baseCtx.user.companyType, toolset, message, !!lastAssistant?.content.includes('[form asked:'));
  let slim = false;
  const toolsUsed = new Set<string>();
  let reply = '';
  let suggestions: string[] = [];
  // At most one forced request_details call per turn (see below).
  let forced = false;
  let forceForm = false;

  // Up to MAX_TOOL_ROUNDS rounds of tool calls; the last pass offers no tools so the model must answer.
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    // A closed client gets no more model calls; everything finished so far is already saved.
    if (sink?.closed()) break;
    let out;
    const force = forceForm;
    forceForm = false;
    const cardBefore = prepared.action;
    // The suggestions block is held back from the stream and stripped from the saved text.
    const filter = sink ? new SuggestionStreamFilter(sink.delta) : null;
    try {
      // After a card is prepared, the last call only words it: a tiny prompt, no tools.
      out = await model.complete(
        slim ? [{ role: 'system', content: cardWordingPrompt(lang) }, ...messages.slice(turnStart)] : messages,
        force ? toolset.specs.filter((t) => t.name === 'request_details') : !slim && round < MAX_TOOL_ROUNDS ? specs : [],
        {
        ...(force ? { toolChoice: 'request_details' } : {}),
        onStatus: sink?.status,
        onDelta: filter ? (t) => filter.push(t) : undefined,
        signal: sink?.signal,
        },
      );
      filter?.flush();
    } catch (e) {
      if (sink?.closed()) break;
      console.error('assistant model failed', e);
      throw new HttpError(502, 'ASSISTANT_UNAVAILABLE', MODEL_ERROR_MESSAGE);
    }
    let calls = round < MAX_TOOL_ROUNDS ? out.toolCalls : [];
    const split0 = splitSuggestions(out.content);
    const split = { ...split0, text: stripPlaceholders(split0.text) };
    // The forced call still gave no form: build the standard booking form here, so the user is never left with prose and nothing to tap.
    if (force && !calls.length && openNote) {
      const rows = await prisma.address.findMany({ where: { companyId: ctx.companyId, isActive: true } });
      calls = [{ id: 'server-form', name: 'request_details', arguments: JSON.stringify(fallbackBookingArgs(openNote, rows, message, ctx.userText)) }];
      split.text = '';
    }
    messages.push({ role: 'assistant', content: split.text, ...(calls.length ? { toolCalls: calls } : {}) });
    const savedReply = await save({
      role: 'assistant',
      content: split.text,
      toolCalls: calls.length ? (calls as unknown as Prisma.InputJsonValue) : undefined,
    });
    lastAssistantId = savedReply.id;
    if (!calls.length) {
      // The model answered an open booking form in prose, with no tool, card or form: the server asks again, forcing the form.
      if (!forced && openNote && round < MAX_TOOL_ROUNDS && !toolsUsed.size && !shown.form && !prepared.action && (await wantsForm(baseCtx.companyId, message, split.text))) {
        forced = true;
        forceForm = true;
        messages.pop();
        await prisma.assistantMessage.delete({ where: { id: savedReply.id } });
        continue;
      }
      reply = split.text;
      suggestions = split.suggestions;
      break;
    }
    // Every call of a saved assistant message gets its result saved, even if the client leaves meanwhile.
    for (const call of calls) {
      toolsUsed.add(call.name);
      sink?.tool(
        call.name,
        toolset.tools.find((t) => t.spec.name === call.name)?.label ?? toolLabel(call.name, call.arguments),
      );
      const before = prepared.action;
      let content = await runTool(ctx, toolset.tools, call.name, call.arguments);
      // request_details found every booking value already known: prepare it here, without another model round.
      if (call.name === 'request_details' && ctx.autoPrepare) {
        const known = ctx.autoPrepare;
        ctx.autoPrepare = undefined;
        if (BOOKING_KEYS.every((k) => known[k] !== undefined) && toolset.tools.some((t) => t.spec.name === 'prepare_booking')) {
          toolsUsed.add('prepare_booking');
          sink?.tool('prepare_booking', 'Preparing the booking');
          content = await runTool(ctx, toolset.tools, 'prepare_booking', JSON.stringify(known));
          if (prepared.action && prepared.action !== before) {
            sink?.action?.(prepared.action);
            autoCard = true;
          } else if (/"prepared":\s*false/.test(content)) ctx.prepareRejected = true;
        }
      }
      if (prepared.action && prepared.action !== before) sink?.action?.(prepared.action);
      if (call.name.startsWith('prepare_') && /"prepared":\s*false/.test(content)) ctx.prepareRejected = true;
      messages.push({ role: 'tool', content, toolCallId: call.id, toolName: call.name });
      await save({ role: 'tool', content, toolCallId: call.id, toolName: call.name });
    }
    // The card was prepared by the server: the model then talks the user through it (card-wording prompt, no tools).
    if (autoCard) {
      slim = true;
      autoCard = false;
    }
    if (prepared.action && prepared.action !== cardBefore) slim = true;
    // A form ends the turn: the user answers it as their next message.
    if (shown.form) {
      const reasked = !!lastAssistant?.content.includes('[form asked:');
      // The presets line keeps the route confirmed when the form was asked again.
      const lead = shown.lead && reasked && shown.form.presets?.length && !ctx.prepareRejected ? [routeLine(shown.form), shown.lead].filter(Boolean).join(' ') : shown.lead;
      reply = lead ?? formReply(split.text, shown.form, reasked, !!ctx.prepareRejected);
      // The saved copy carries a compact note of what the form asked and what is known, so later turns keep it.
      const done = await save({ role: 'assistant', content: `${reply}${formNote(shown.form)}` });
      lastAssistantId = done.id;
      if (shown.lead || !split.text.trim()) sink?.delta(reply);
      break;
    }
  }
  await prisma.assistantConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  // The card belongs to the reply that announces it, so the history can show it again with its status.
  if (prepared.action && lastAssistantId)
    await prisma.assistantAction.update({ where: { id: prepared.action.id }, data: { messageId: lastAssistantId } });
  return {
    action: prepared.action,
    conversationId,
    reply,
    // A booking card gets "change ..." suggestions built from its fields (no model call); never confirm or cancel.
    suggestions: shown.form
      ? []
      : prepared.action
        ? dropCardSuggestions(prepared.action.kind === 'CREATE_BOOKING' ? cardSuggestions(prepared.action, lang) : suggestions)
        : suggestions,
    form: shown.form,
    toolsUsed: [...toolsUsed],
    trips: [...trips].map(([number, id]) => ({ number, id, href: toolset.tripHref(id) })),
  };
}

/** Drops lines that are only an angle-bracket placeholder the model wrote instead of acting (e.g. <ask the user ...>); other text is untouched. */
export const stripPlaceholders = (text: string) =>
  text.replace(/^[ \t]*<[^<>\n]{3,}>[ \t]*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

/** Machine note kept in history (stripped from what the user sees by the mapper): what was asked, what is known. */
function formNote(form: FormView): string {
  const asked = form.fields.filter((f) => f.value === undefined).map((f) => f.label);
  const known = form.fields.filter((f) => f.value !== undefined).map((f) => `${f.label}=${f.value}`);
  return `\n[form asked: ${asked.join(', ') || 'nothing'}; already known: ${known.join('; ') || 'nothing'}]`;
}

/**
 * Whether prose in answer to an open booking form should be turned into a form: the reply asks for booking details or the
 * user's words hold a place. A real question or a cancel ("what is a 32ft SXL?", "never mind") is answered as text.
 */
async function wantsForm(companyId: string, message: string, reply: string): Promise<boolean> {
  if (/\?|\b(cancel|never ?mind|forget it|stop)\b/i.test(message)) return false;
  if (/\b(material|weight|pickup|drop|form|details|route|tap|fill)\b/i.test(reply)) return true;
  const rows = await prisma.address.findMany({ where: { companyId, isActive: true } });
  const r = routeFromUserText(message, message, rows);
  return !!(r.pickup || r.drop);
}

/** "Got it, A → B." when the form has both places; "" otherwise. */
function routeLine(form: FormView): string {
  const v = (k: string) => {
    const x = form.fields.find((f) => f.key === k)?.value;
    return typeof x === 'string' ? x : '';
  };
  return v('pickup') && v('drop') ? `Got it, ${v('pickup')} → ${v('drop')}.` : '';
}

/** The line that goes with a form: the model's own opening if it wrote one, else a friendly lead-in built from the form title. */
function formReply(text: string, form: FormView, reask = false, rejected = false): string {
  const line = text.split('\n').find((l) => l.trim())?.trim() ?? '';
  if (line && line.length <= 300) return line;
  const t = form.title.replace(/[.!?:]+$/, '');
  if (reask) {
    // A real correction: a prepare_ call was refused, or the title names a specific problem (not just "details").
    if (rejected || !/\bdetails\b/i.test(t)) return `Thanks, but I still need to fix one thing before I can go on: ${t.toLowerCase()}.`;
    const route = routeLine(form);
    if (route) return `${route} Just a few more details and I'll set it up.`;
    return "Sorry, I didn't catch that. Pick from the options below, or say it again.";
  }
  return /[.!?]$/.test(form.title) ? form.title : `Happy to help with that. Could you fill in these details (${t.toLowerCase()})?`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const istWeekday = () => WEEKDAYS[new Date(`${istToday()}T00:00:00Z`).getUTCDay()];

export async function listConversations(ctx: ToolContext) {
  const rows = await prisma.assistantConversation.findMany({
    where: { companyId: ctx.companyId, userId: ctx.user.id },
    orderBy: { updatedAt: 'desc' },
    take: CONVERSATION_LIST_LIMIT,
  });
  return { conversations: rows.map(toConversationView) };
}

export async function getConversation(ctx: ToolContext, id: string) {
  const c = await ownConversation(ctx, id);
  const rows = await prisma.assistantMessage.findMany({
    where: { conversationId: c.id, role: { in: ['user', 'assistant'] satisfies MessageRole[] }, NOT: { content: '' } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const actions = await prisma.assistantAction.findMany({
    where: { conversationId: c.id, messageId: { in: rows.map((m) => m.id) } },
  });
  const byMessage = new Map(actions.map((a) => [a.messageId, toActionView(a)]));
  return {
    conversation: toConversationView(c),
    messages: rows.map((m) => ({
      ...toMessageView(m),
      ...(byMessage.has(m.id) ? { action: byMessage.get(m.id) } : {}),
    })),
  };
}
