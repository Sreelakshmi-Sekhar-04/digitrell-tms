import type { AssistantMessage, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { istToday } from '../../utils/date.utils';
import { HttpError, notFound } from '../../errors/http-error';
import {
  CONVERSATION_LIST_LIMIT,
  type MessageRole,
  MAX_HISTORY_MESSAGES,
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
import { toolsetFor } from './assistant.toolsets';
import { runTool } from './tools/run-tool';

let azure: ChatModel | null = null;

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
    return { role: 'tool', content: m.content, toolCallId: m.toolCallId ?? '', toolName: m.toolName ?? '' };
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
  /** True once the client has gone: no further model calls are made. */
  closed(): boolean;
  signal?: AbortSignal;
}

export interface TurnResult {
  conversationId: string;
  reply: string;
  toolsUsed: string[];
  trips: { number: string; id: string; href: string }[];
  action: ActionView | null;
}

/**
 * Checks limits and opens (or finds) the conversation. Everything that can fail with a plain HTTP error
 * happens here, so a streaming endpoint can still answer with JSON before it sends any event.
 */
export async function startTurn(ctx: ToolContext, input: { conversationId: string | null; message: string }) {
  const model = chatModel();
  checkUsage(ctx.user.id);
  const conversation = input.conversationId
    ? await ownConversation(ctx, input.conversationId)
    : await prisma.assistantConversation.create({
        data: { companyId: ctx.companyId, userId: ctx.user.id, title: input.message.slice(0, TITLE_LENGTH) },
      });
  return {
    conversationId: conversation.id,
    run: (sink?: TurnSink) => runTurn(ctx, model, conversation.id, input.message, sink),
  };
}

export async function sendMessage(ctx: ToolContext, input: { conversationId: string | null; message: string }) {
  return (await startTurn(ctx, input)).run();
}

async function runTurn(
  baseCtx: ToolContext,
  model: ChatModel,
  conversationId: string,
  message: string,
  sink?: TurnSink,
): Promise<TurnResult> {
  const toolset = toolsetFor(baseCtx.user.companyType);
  const trips = new Map<string, string>();
  const prepared: { action: ActionView | null } = { action: null };
  const ctx: ToolContext = { ...baseCtx, trips, conversationId, prepared };
  let lastAssistantId = '';
  const save = (m: NewMessage) => prisma.assistantMessage.create({ data: { ...m, conversationId } });

  const history = await loadHistory(conversationId);
  await save({ role: 'user', content: message });
  const messages: ChatMessage[] = [
    { role: 'system', content: toolset.systemPrompt },
    // Today changes every day, so it is sent per turn and the prompt above stays frozen.
    { role: 'system', content: `Today's date in India is ${istToday()} (${istWeekday()}).` },
    ...history,
    { role: 'user', content: message },
  ];
  const toolsUsed = new Set<string>();
  let reply = '';

  // Up to MAX_TOOL_ROUNDS rounds of tool calls; the last pass offers no tools so the model must answer.
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    // A closed client gets no more model calls; everything finished so far is already saved.
    if (sink?.closed()) break;
    let out;
    try {
      out = await model.complete(messages, round < MAX_TOOL_ROUNDS ? toolset.specs : [], {
        onDelta: sink?.delta,
        signal: sink?.signal,
      });
    } catch (e) {
      if (sink?.closed()) break;
      console.error('assistant model failed', e);
      throw new HttpError(502, 'ASSISTANT_UNAVAILABLE', MODEL_ERROR_MESSAGE);
    }
    const calls = round < MAX_TOOL_ROUNDS ? out.toolCalls : [];
    messages.push({ role: 'assistant', content: out.content, ...(calls.length ? { toolCalls: calls } : {}) });
    const savedReply = await save({
      role: 'assistant',
      content: out.content,
      toolCalls: calls.length ? (calls as unknown as Prisma.InputJsonValue) : undefined,
    });
    lastAssistantId = savedReply.id;
    if (!calls.length) {
      reply = out.content;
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
      const content = await runTool(ctx, toolset.tools, call.name, call.arguments);
      if (prepared.action && prepared.action !== before) sink?.action?.(prepared.action);
      messages.push({ role: 'tool', content, toolCallId: call.id, toolName: call.name });
      await save({ role: 'tool', content, toolCallId: call.id, toolName: call.name });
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
    toolsUsed: [...toolsUsed],
    trips: [...trips].map(([number, id]) => ({ number, id, href: toolset.tripHref(id) })),
  };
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
