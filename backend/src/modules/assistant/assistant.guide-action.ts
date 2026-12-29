/**
 * Guided (click-first) actions in the carrier chat. A tapped option such as "Reached pickup" or "Assign truck"
 * runs the SAME carrier action the AI uses (actions/carrier/*.action.ts): same role check, same screen rules,
 * same summary card, Confirm, stale check and audit. Nothing changes here; the user still presses Confirm.
 *
 * Only the signed-in company type's own actions can be prepared (a shipper cannot reach a carrier action and the
 * other way round), and the arguments are the action's own tool parameters, so a click can do nothing the AI
 * could not. Role checks live in each action's prepare() and confirm(), never in the browser.
 */
import { prisma } from '../../lib/prisma';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import { CARRIER_ACTIONS } from './actions/carrier.index';
import { SHIPPER_ACTIONS } from './actions/shipper.index';
import { savePendingAction } from './assistant.actions';
import { TITLE_LENGTH } from './assistant.constants';
import { checkUsage } from './assistant.limits';
import { chatTrip, GENERAL_CHAT_MARK, visibleTripId } from './assistant.trips';
import type { ActionDefinition, ActionView, AttachmentRef, ToolContext } from './assistant.types';

const MAX_VALUE = 200;
const MAX_SAID = 500;

/**
 * Shipper decisions a notification message offers as buttons (award a quote, ask all carriers, approve an invoice).
 * Each still opens its own confirm card; the shipper's guided chat books through assistant.guide.ts.
 */
const SHIPPER_CLICKABLE = ['AWARD_QUOTE', 'BROADCAST_NOW', 'APPROVE_INVOICE'];

/** The actions a click can prepare, by company type. */
const GUIDED_ACTIONS: Record<'SHIPPER' | 'CARRIER', ActionDefinition[]> = {
  SHIPPER: SHIPPER_ACTIONS.filter((a) => SHIPPER_CLICKABLE.includes(a.kind)),
  CARRIER: CARRIER_ACTIONS,
};

export interface GuidedActionInput {
  conversationId: string | null;
  /** The shipment whose chat the option was tapped in. */
  tripId?: string | null;
  kind: string;
  args: Record<string, string | number | boolean>;
  /** What the user's bubble says (the option tapped, or the form's answers). */
  said: string;
  attachments: AttachmentRef[];
}

export interface GuidedActionResult {
  conversationId: string;
  reply: string;
  action?: ActionView;
  error?: string;
  fields?: Record<string, string>;
  options?: string[];
}

/** The actions' messages are written for the AI ("Ask the user for..."); the chat says them to the user. */
const forUser = (m: string) =>
  m
    .replace(/\bAsk the user to /gi, 'Please ')
    .replace(/\bAsk the user for /gi, 'Please give ')
    .replace(/;\s*ask (the user )?which one\.?$/i, '. Pick one.');

const clean = (v: string) =>
  // eslint-disable-next-line no-control-regex
  v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** The request body: a known action kind and only that action's own parameters, as plain values. */
export function parseGuidedAction(body: unknown, companyType: 'SHIPPER' | 'CARRIER') {
  const b = (body ?? {}) as Record<string, unknown>;
  const kind = typeof b.kind === 'string' ? b.kind : '';
  const def = GUIDED_ACTIONS[companyType].find((a) => a.kind === kind);
  if (!def) throw badRequest('That action is not available in the chat for your workspace.');
  const raw = b.args;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest('Send the action details as args.');
  const known = new Set(Object.keys((def.tool.parameters as { properties?: object }).properties ?? {}));
  const args: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!known.has(k)) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) args[k] = v;
    else if (typeof v === 'string') {
      const s = clean(v).slice(0, MAX_VALUE);
      if (s) args[k] = s;
    }
  }
  const said = typeof b.said === 'string' ? clean(b.said).slice(0, MAX_SAID) : '';
  const conversationId = typeof b.conversationId === 'string' && b.conversationId ? b.conversationId : null;
  const tripId = typeof b.tripId === 'string' && b.tripId ? b.tripId.slice(0, 60) : null;
  return { def, kind, args, said: said || def.title, conversationId, tripId };
}

/**
 * Prepares the card for a tapped action. The user's choice and the reply are stored in the chat's conversation
 * (a new one when none is open), so Past chats and the AI see them like any other turn. A role the action does
 * not allow is a 403 (nothing stored); a rule the shipment does not meet (wrong stage, papers expired, missing
 * detail) is answered in the chat with the action's own words.
 */
export async function prepareGuidedAction(
  ctx: ToolContext,
  def: ActionDefinition,
  input: GuidedActionInput,
): Promise<GuidedActionResult> {
  // Same per-user limits as a chat message.
  checkUsage(ctx.user.id);
  const about = await chatTrip(ctx.companyId, ctx.user.companyType, input.tripId ?? null);
  const general = !!ctx.general && !about;
  const run: ToolContext = { ...ctx, general, chatTrip: about ?? undefined, trips: new Map(), attachments: input.attachments, userText: input.said, lastUserText: input.said };
  let prepared: Awaited<ReturnType<ActionDefinition['prepare']>> | null = null;
  let refusal: HttpError | null = null;
  try {
    prepared = await def.prepare(run, input.args);
  } catch (e) {
    // Not allowed for this role, or not this company's shipment: refuse outright, nothing is stored.
    if (!(e instanceof HttpError) || e.status === 401 || e.status === 403) throw e;
    refusal = e;
  }

  const conversation = input.conversationId
    ? await prisma.assistantConversation.findFirst({
        where: { id: input.conversationId, companyId: ctx.companyId, userId: ctx.user.id },
      })
    : await prisma.assistantConversation.create({
        data: { companyId: ctx.companyId, userId: ctx.user.id, title: input.said.slice(0, TITLE_LENGTH) },
      });
  if (!conversation) throw notFound('That conversation no longer exists.');
  const conversationId = conversation.id;
  const save = (role: 'user' | 'assistant', content: string) =>
    prisma.assistantMessage.create({ data: { conversationId, role, content, tripId: about?.id ?? null, ...(general ? { toolName: GENERAL_CHAT_MARK } : {}) } });
  const touch = () => prisma.assistantConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
  const userMsg = await save('user', input.said);

  if (prepared && 'payload' in prepared) {
    const action = await savePendingAction({ ...run, conversationId }, def, prepared);
    const reply = `Here's what I'll do. Have a look, and press ${def.confirmLabel} when you're happy. Nothing changes until then.`;
    const msg = await save('assistant', reply);
    // An action on a known shipment tags the exchange with it (a new booking has no trip until it is confirmed).
    // Tapped in a shipment's chat, it stays in that chat (the card names the shipment it is for).
    const tripId = about || general ? null : await visibleTripId(ctx.companyId, (prepared.payload as Record<string, unknown>).tripId);
    if (tripId) await prisma.assistantMessage.updateMany({ where: { id: { in: [userMsg.id, msg.id] } }, data: { tripId } });
    await prisma.assistantAction.update({ where: { id: action.id }, data: { messageId: msg.id } });
    await touch();
    return { conversationId, reply, action };
  }

  const fields = refusal?.fields ?? (prepared && 'fields' in prepared ? prepared.fields : undefined);
  const problems = prepared && !('payload' in prepared) ? (prepared.problems ?? []) : [];
  const options = problems.flatMap((p) => (Array.isArray(p.options) ? p.options.map(String) : []));
  const said = problems
    .map((p) => (typeof p.problem === 'string' ? p.problem.replace(/;?\s*(ask|offer) .*$/i, '.') : ''))
    .filter(Boolean)
    .join(' ');
  const error =
    refusal?.message ?? (prepared && !('payload' in prepared) ? prepared.error : undefined) ?? (said || 'That could not be prepared.');
  const reply = `I couldn't prepare that. ${forUser(error)}`;
  await save('assistant', reply);
  await touch();
  return {
    conversationId,
    reply,
    error: forUser(error),
    ...(fields ? { fields: fields as Record<string, string> } : {}),
    ...(options.length ? { options } : {}),
  };
}
