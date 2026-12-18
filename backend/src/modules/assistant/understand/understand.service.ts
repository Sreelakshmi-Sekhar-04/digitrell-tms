/**
 * One understood turn: message -> model (JSON, 8 s) -> validate -> rules fallback -> merge with the conversation
 * context -> shared decisions or the role handler. Nothing here executes anything; a consequential intent at most
 * prepares an existing action card (inside the handler).
 */
import { prisma } from '../../../lib/prisma';
import { env } from '../../../config/env';
import { TITLE_LENGTH } from '../assistant.constants';
import { checkUsage, markCounted } from '../assistant.limits';
import { chatModel, ownConversation } from '../assistant.service';
import type { ChatModel } from '../llm/chat-model';
import type { ToolContext } from '../assistant.types';
import { loadContext, saveContext } from './understand.context';
import { HANDLERS } from './understand.handlers';
import { understandByModel } from './understand.model';
import { extractEntities, matchTopic, understandByRules } from './understand.rules';
import { cleanText, isSharedIntent, normShipmentNumber, specOf, type Understood } from './understand.validate';
import type {
  ConversationContext, Decision, Entities, EntityKey, RoleHandler, Understanding, UnderstandOption, UnderstandResponse,
} from './understand.types';

export { HANDLERS };

export interface UnderstandInput {
  message: string;
  conversationId: string | null;
  source?: 'voice';
  /** A shipment number the browser has open: only a hint, the handler checks it against the company's records. */
  focus?: string;
}

/** Below this a model's role intent goes to the full AI chat instead of being acted on. */
const MIN_CONFIDENCE = 0.4;
const HOOK = /\[\[fake:[a-z-]+\]\]/g;

/** At most two next steps for a greeting or help, by role. */
const STARTERS: Record<'SHIPPER' | 'CARRIER', UnderstandOption[]> = {
  SHIPPER: [{ label: 'Book a shipment', run: { kind: 'book' } }, { label: 'Track a shipment', say: 'Where is my shipment?' }],
  CARRIER: [{ label: 'New requests', say: 'Show my new requests' }, { label: 'My shipments', run: { kind: 'cShipments' } }],
};

const STRING_KEYS = new Set<EntityKey>(['pickup', 'drop', 'material', 'truckType', 'note', 'driverName', 'value']);
const FIELD_KEY: Record<string, EntityKey> = {
  pickup: 'pickup', drop: 'drop', date: 'date', time: 'time', trucktype: 'truckType', weight: 'weight', material: 'material',
  truck: 'truckNumber', driver: 'driverName', shipment: 'shipmentNumber',
};

/** A correction's field and value to typed entities (value as said, read with the same extraction as a message). */
function applyField(e: Entities): { entities: Entities; ambiguousPlace?: string } {
  const { field, value, ...rest } = e;
  const out: Entities = { ...rest };
  if (!field && !value) return { entities: out };
  const key = field ? FIELD_KEY[field.replace(/_/g, '').toLowerCase()] : undefined;
  if (!key) {
    // A bare place ("Thrissur instead") with nothing to say whether it is the pickup or the drop.
    const typed = ['date', 'time', 'weight', 'truckNumber', 'shipmentNumber', 'truckType', 'problemKind', 'status', 'driverName'].some((k) => out[k as EntityKey] !== undefined);
    return typed || !value ? { entities: out } : { entities: out, ambiguousPlace: value };
  }
  if (value) {
    const read = extractEntities(value);
    if (key === 'weight') {
      if (read.weight) (out.weight = read.weight), (out.weightUnit = read.weightUnit);
      else if (Number.isFinite(Number(value))) out.weight = Number(value);
    } else if (STRING_KEYS.has(key)) (out as Record<string, unknown>)[key] = cleanText(value);
    else if (read[key] !== undefined) (out as Record<string, unknown>)[key] = read[key];
  }
  return { entities: out };
}

interface Merged {
  intent: string;
  entities: Entities;
  ambiguousPlace?: string;
}

/** Folds the pending workflow and references (this / first / last, the focus) into what was understood. */
export function mergeContext(u: Understood, context: ConversationContext, message: string): Merged {
  let { intent, entities } = u;
  const p = context.pending;
  let ambiguousPlace: string | undefined;
  if (p && intent !== 'deny' && intent !== 'confirm') {
    const words = message.trim().split(/\s+/).length;
    const answersMissing = p.missing.some((k) => entities[k] !== undefined) && words <= 4;
    if (intent === 'correction') {
      const applied = applyField(entities);
      ambiguousPlace = applied.ambiguousPlace;
      intent = p.intent;
      entities = { ...p.entities, ...applied.entities };
    } else if (intent === 'unknown' && p.missing.length && !Object.keys(entities).length && words <= 12) {
      const key = p.missing.find((k) => STRING_KEYS.has(k) || k === 'note');
      intent = p.intent;
      entities = { ...p.entities, ...(key ? { [key]: cleanText(message) } : {}) };
    } else if (intent === 'unknown' || answersMissing || (intent === p.intent && p.missing.length)) {
      intent = p.intent;
      entities = { ...p.entities, ...entities };
    }
  } else if (intent === 'correction' && !p) {
    intent = 'unknown';
  }
  // "this", "the previous one", "the first one", "the last one" to a shipment number.
  if (!entities.shipmentNumber && entities.reference) {
    const l = context.lastList?.numbers ?? [];
    const f = context.focus?.number;
    const pick: Record<string, string | undefined> = {
      this: f ?? (l.length === 1 ? l[0] : undefined),
      previous: f && l.includes(f) ? l[l.indexOf(f) - 1] : undefined,
      first: l[0],
      second: l[1],
      third: l[2],
      last: l[l.length - 1],
    };
    const n = pick[entities.reference];
    if (n) entities = { ...entities, shipmentNumber: n };
  }
  return { intent, entities, ambiguousPlace };
}

function missingOf(handler: RoleHandler, intent: string, e: Entities, focus?: string): EntityKey[] {
  const spec = specOf(handler, intent);
  if (!spec) return [];
  const missing = spec.required.filter((k) => e[k] === undefined);
  if (spec.needsShipment && !e.shipmentNumber && !focus) missing.push('shipmentNumber');
  return missing;
}

const noteOf = (intent: string, numbers: string[]) => `\n[understood: ${intent}${numbers.length ? `; shown: ${numbers.slice(0, 6).join(', ')}` : ''}]`;

export async function understandTurn(ctx: ToolContext, input: UnderstandInput): Promise<UnderstandResponse> {
  checkUsage(ctx.user.id);
  const role = ctx.user.companyType === 'CARRIER' ? 'CARRIER' : 'SHIPPER';
  const handler = HANDLERS[role];
  const conversation = input.conversationId
    ? await ownConversation(ctx, input.conversationId)
    : await prisma.assistantConversation.create({
        data: { companyId: ctx.companyId, userId: ctx.user.id, title: input.message.slice(0, TITLE_LENGTH) },
      });
  const conversationId = conversation.id;

  let context = await loadContext(conversationId);
  const hint = normShipmentNumber(input.focus);
  if (hint) context = { ...context, focus: { number: hint } };

  const text = env.assistantFakeModel ? input.message.replace(HOOK, ' ').replace(/\s+/g, ' ').trim() || input.message : input.message;
  const recentRows = await prisma.assistantMessage.findMany({
    where: { conversationId, role: { in: ['user', 'assistant'] } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 4,
  });
  const recent = recentRows.reverse().map((m) => ({ role: m.role, content: m.content }));

  // Model first (JSON only); any failure, timeout or unusable output falls back to the rules.
  let model: ChatModel | null = null;
  try {
    model = chatModel();
  } catch {
    model = null;
  }
  let understood = model ? await understandByModel(model, handler, input.message, context, recent) : null;
  const source: 'model' | 'rules' = understood ? 'model' : 'rules';
  understood ??= understandByRules(text, handler, context);

  const merged = mergeContext(understood, context, text);
  const focusNumber = merged.entities.shipmentNumber ?? context.focus?.number;
  const u: Understanding = {
    role,
    intent: merged.intent,
    entities: merged.entities,
    missing: missingOf(handler, merged.intent, merged.entities, focusNumber),
    ambiguous: false,
    confidence: understood.confidence,
    needsConfirmation: false,
    source,
  };

  const decision = await decideTurn(ctx, handler, conversationId, text, u, context, merged.ambiguousPlace, merged.intent !== understood.intent);

  // The AI turn saves its own messages; every other outcome is saved here so history and Past chats show it.
  const actionId = decision.action?.id;
  if (decision.next !== 'chat') {
    const numbers = decision.records?.map((r) => r.number) ?? [];
    await prisma.assistantMessage.create({ data: { conversationId, role: 'user', content: input.message } });
    const reply = await prisma.assistantMessage.create({
      data: { conversationId, role: 'assistant', content: `${decision.reply}${noteOf(u.intent, numbers)}` },
    });
    if (actionId) await prisma.assistantAction.update({ where: { id: actionId }, data: { messageId: reply.id } });
    await prisma.assistantConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  }
  await saveContext(conversationId, decision.context ?? { ...context, pending: u.intent === 'deny' ? undefined : context.pending, lastIntent: u.intent });

  // The AI turn that follows a 'chat' result is the same message: it uses this count instead of taking another.
  if (decision.next === 'chat') markCounted(ctx.user.id, input.message);

  return {
    conversationId,
    understanding: { ...u, ambiguous: decision.ambiguous ?? decision.next === 'clarify', needsConfirmation: decision.needsConfirmation ?? decision.next === 'confirm' },
    next: decision.next,
    reply: decision.next === 'chat' ? '' : decision.reply,
    options: (decision.options ?? []).slice(0, 2),
    ...(decision.records ? { records: decision.records } : {}),
    ...(decision.run ? { run: decision.run } : {}),
    ...(decision.action ? { action: decision.action } : {}),
    ...(decision.href ? { href: decision.href } : {}),
  };
}

const CHAT: Decision = { next: 'chat', reply: '' };

/** Shared decisions first; role intents go to the handler. Any failure inside a handler hands the message to the AI chat. */
async function decideTurn(
  ctx: ToolContext,
  handler: RoleHandler,
  conversationId: string,
  message: string,
  u: Understanding,
  context: ConversationContext,
  ambiguousPlace?: string,
  continued = false,
): Promise<Decision> {
  const starters = STARTERS[handler.role];
  const clear = { ...context, pending: undefined };
  switch (u.intent) {
    case 'greeting':
      return { next: 'answer', reply: `Hi! ${handler.capabilities}`, options: starters, context: { ...clear, lastIntent: 'greeting' } };
    case 'help':
      return { next: 'answer', reply: handler.capabilities, options: starters, context: { ...clear, lastIntent: 'help' } };
    case 'deny':
      return { next: 'answer', reply: context.pending ? "Okay, I've dropped that. What else can I do?" : 'No problem. What would you like to do?', options: starters, context: { ...clear, lastIntent: 'deny' } };
    case 'general_question': {
      const topic = u.entities.topic ?? matchTopic(message, handler);
      const k = topic ? handler.knowledge[topic] : undefined;
      return k ? { next: 'answer', reply: k.answer, options: [], context: { ...context, lastIntent: 'general_question' } } : CHAT;
    }
    case 'unsupported': {
      const words = new Set(message.toLowerCase().split(/\W+/).filter((w) => w.length > 3));
      const score = (l: string) => l.toLowerCase().split(/\W+/).filter((w) => words.has(w)).length;
      const best = [...handler.limits].sort((a, b) => score(b) - score(a))[0];
      return { next: 'answer', reply: `I can't do that in the chat. ${best ?? ''}`.trim(), options: starters, context: { ...clear, lastIntent: 'unsupported' } };
    }
    case 'unknown':
    case 'correction':
      return CHAT;
    case 'confirm':
    case 'show_more':
      break; // the handler continues the pending workflow or the last list
    default:
      if (!specOf(handler, u.intent)) return CHAT;
      if (u.source === 'model' && u.confidence < MIN_CONFIDENCE && !continued) return CHAT;
  }
  if (ambiguousPlace) {
    return {
      next: 'clarify',
      reply: `Should I change the pickup or the drop to ${ambiguousPlace}?`,
      options: [{ label: `Pickup: ${ambiguousPlace}`, say: `change the pickup to ${ambiguousPlace}` }, { label: `Drop: ${ambiguousPlace}`, say: `change the drop to ${ambiguousPlace}` }],
      ambiguous: true,
      context: { ...context, lastIntent: u.intent },
    };
  }
  try {
    const d = await handler.decide({ ctx, conversationId, message, context }, u);
    return isSharedIntent(u.intent) && d.next === 'chat' ? { ...CHAT, context: d.context } : d;
  } catch (e) {
    console.error('assistant understand: handler failed, handing to the AI chat', e);
    return CHAT;
  }
}
