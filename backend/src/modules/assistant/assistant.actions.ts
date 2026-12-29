import type { AssistantAction, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, notFound } from '../../errors/http-error';
import { tripLabels, visibleTripId } from './assistant.trips';
import { ACTION_TTL_MS } from './assistant.constants';
import { actionFor } from './actions/registry';
import type {
  ActionDefinition,
  ActionResult,
  ActionSelect,
  ActionSwitch,
  ActionStatus,
  ActionView,
  PreparedAction,
  SummaryLine,
  ToolContext,
} from './assistant.types';

/** Where the offer the user was shown is kept inside the stored payload; stripped before the action module sees it. */
const OFFER_KEY = '_offer';
/** Where the card's choices (carriers to untick) are kept inside the stored payload; stripped before the action module sees it. */
const SELECT_KEY = '_select';
/** The prepare arguments and the offered switch, kept in the payload for the switch route; stripped before the action module sees it. */
const ARGS_KEY = '_args';
const SWITCH_KEY = '_switch';

/** Rows confirmed before results carried a message: build one so old conversations still render. */
function resultOf(ref: unknown): ActionResult | undefined {
  if (!ref || typeof ref !== 'object') return undefined;
  const r = ref as Record<string, unknown>;
  if (typeof r.message === 'string') return r as ActionResult;
  if (typeof r.tripNumber === 'string')
    return { ...r, message: `Booked ${r.tripNumber}`, ...(r.tripId ? { href: `/shipments/${String(r.tripId)}` } : {}) };
  return undefined;
}

function switchOf(a: AssistantAction): ActionSwitch | undefined {
  const s = (a.payload as Record<string, unknown> | null)?.[SWITCH_KEY];
  return s && typeof s === 'object' ? (s as ActionSwitch) : undefined;
}

function selectOf(a: AssistantAction): ActionSelect | undefined {
  const s = (a.payload as Record<string, unknown> | null)?.[SELECT_KEY];
  return s && typeof s === 'object' ? (s as ActionSelect) : undefined;
}

/** The card the chat shows: what will happen if the user confirms. Never holds ids of other records. */
export function toActionView(a: AssistantAction): ActionView {
  const def = actionFor(a.kind);
  const expired = a.status === 'PENDING' && a.expiresAt.getTime() <= Date.now();
  const result = a.status === 'CONFIRMED' ? resultOf(a.resultRef) : undefined;
  return {
    id: a.id,
    kind: a.kind,
    title: def?.title ?? 'Action',
    lines: a.summary as unknown as SummaryLine[],
    status: (expired ? 'EXPIRED' : a.status) as ActionStatus,
    expiresAt: a.expiresAt.toISOString(),
    confirmLabel: def?.confirmLabel ?? 'Confirm',
    danger: def?.danger ?? false,
    ...(result ? { result } : {}),
    ...(selectOf(a) ? { select: selectOf(a) } : {}),
    ...(a.status === 'PENDING' && !expired && switchOf(a) ? { switch: switchOf(a) } : {}),
  };
}

/**
 * Cancels the cards a new one replaces: those waiting in the same chat (the shipment their message is about, or
 * General). A shipment's chat goes on across New chat, so its card is looked for in all of the user's own
 * conversations; General's only in this one. Only one booking card waits at all, so the same load is never booked twice.
 */
async function cancelWaiting(db: Prisma.TransactionClient, ctx: ToolContext, conversationId: string, chat: string | null, kind: string) {
  const waiting = await db.assistantAction.findMany({
    where: { userId: ctx.user.id, companyId: ctx.companyId, status: 'PENDING' },
    select: { id: true, kind: true, conversationId: true, message: { select: { tripId: true } } },
  });
  const ids = waiting
    .filter(
      (w) =>
        (w.conversationId === conversationId && (!w.message || w.message.tripId === chat)) ||
        (!!chat && w.message?.tripId === chat) ||
        (kind === 'CREATE_BOOKING' && w.kind === 'CREATE_BOOKING'),
    )
    .map((w) => w.id);
  if (ids.length) await db.assistantAction.updateMany({ where: { id: { in: ids }, status: 'PENDING' }, data: { status: 'CANCELLED' } });
}

/** A card about another shipment than the chat it is prepared in says so on its first line. */
async function withOtherShipmentNote(ctx: ToolContext, prepared: PreparedAction): Promise<SummaryLine[]> {
  const target = prepared.payload.tripId;
  const here = ctx.chatTrip;
  if (!here || typeof target !== 'string' || target === here.id) return prepared.lines;
  const other = (await tripLabels(ctx.companyId, [target])).get(target);
  return other ? [{ label: 'Note', value: `This is for ${other.number}, not ${here.number}.` }, ...prepared.lines] : prepared.lines;
}

/** Stores a prepared action. A new one cancels the one still waiting in the same chat. */
export async function savePendingAction(
  ctx: ToolContext,
  def: ActionDefinition,
  prepared: PreparedAction,
): Promise<ActionView> {
  if (!ctx.conversationId) throw new Error('No conversation for the action.');
  const conversationId = ctx.conversationId;
  const payload = {
    ...prepared.payload,
    ...(prepared.offerSnapshot ? { [OFFER_KEY]: prepared.offerSnapshot } : {}),
    ...(prepared.select ? { [SELECT_KEY]: prepared.select } : {}),
    ...(prepared.args ? { [ARGS_KEY]: prepared.args } : {}),
    ...(prepared.switch ? { [SWITCH_KEY]: prepared.switch } : {}),
  };
  const lines = await withOtherShipmentNote(ctx, prepared);
  const chat = ctx.chatTrip?.id ?? (ctx.general || typeof prepared.payload.tripId !== 'string' ? null : prepared.payload.tripId);
  const action = await prisma.$transaction(async (tx) => {
    await cancelWaiting(tx, ctx, conversationId, chat, def.kind);
    return tx.assistantAction.create({
      data: {
        conversationId,
        companyId: ctx.companyId,
        userId: ctx.user.id,
        kind: def.kind,
        payload: payload as Prisma.InputJsonValue,
        summary: lines as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + ACTION_TTL_MS),
      },
    });
  });
  return toActionView(action);
}

/** Only the owner (same user and company) can see or act on an action; anyone else gets a 404. */
async function ownAction(ctx: ToolContext, id: string) {
  const a = await prisma.assistantAction.findFirst({ where: { id, companyId: ctx.companyId, userId: ctx.user.id } });
  if (!a) throw notFound('That action no longer exists.');
  return a;
}

/**
 * The ids the user kept ticked on the card: every one must be an option the card showed, and at least one. No body means all
 * (older clients). Always returns the explicit ids when the card has choices, so nobody is invited who was not on the card.
 */
function checkSelection(shown: ActionSelect | undefined, raw: unknown): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!shown) throw new HttpError(400, 'NOTHING_TO_CHOOSE', 'This action has nothing to choose.');
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string'))
    throw new HttpError(400, 'INVALID_SELECTION', 'Send the chosen ids as a list.');
  const ids = [...new Set(raw as string[])];
  if (!ids.length) throw new HttpError(400, 'INVALID_SELECTION', 'Pick at least one carrier');
  const known = new Set(shown.options.map((o) => o.id));
  if (ids.some((x) => !known.has(x))) throw new HttpError(400, 'INVALID_SELECTION', 'That choice was not on the card.');
  if (shown.single && ids.length > 1) throw new HttpError(400, 'INVALID_SELECTION', 'Choose one carrier.');
  return ids;
}

/** Thrown inside the confirm transaction when the card no longer holds; rolls the claim back. */
class StaleSignal extends Error {}

const done = () => new HttpError(409, 'ACTION_ALREADY_DONE', 'This action was already confirmed or cancelled.');
const expired = () =>
  new HttpError(409, 'ACTION_EXPIRED', 'This request expired. Ask the assistant to prepare it again.');

/**
 * Runs a prepared action as the signed-in user, with the same checks as the screen. The PENDING to CONFIRMED
 * switch is a single conditional update inside the same transaction as the action's own writes, so a double
 * click acts once and a failure leaves nothing half done. Audits and notifications run after the commit.
 */
export async function confirmAction(ctx: ToolContext, id: string, selection?: unknown) {
  const a = await ownAction(ctx, id);
  if (a.status === 'EXPIRED') throw expired();
  if (a.status !== 'PENDING') throw done();
  if (a.expiresAt.getTime() <= Date.now()) {
    await prisma.assistantAction.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
    throw expired();
  }
  const def = actionFor(a.kind);
  if (!def) throw notFound('That action no longer exists.');
  const { [OFFER_KEY]: offer, [SELECT_KEY]: shown, [ARGS_KEY]: _args, [SWITCH_KEY]: _switch, _view: _legacyView, ...payload } = a.payload as Record<string, unknown>;
  const selected = checkSelection(shown as ActionSelect | undefined, selection);

  // The stale check runs inside the claiming transaction, reading through it, so what it compares is what
  // the action then acts on. A stale card rolls the claim back and is cancelled outside.
  const offerArg = typeof offer === 'string' ? offer : undefined;
  let outcome: Awaited<ReturnType<typeof def.confirm>>;
  try {
    outcome = await prisma.$transaction(async (tx) => {
      const claimed = await tx.assistantAction.updateMany({
        where: { id, status: 'PENDING', expiresAt: { gt: new Date() } },
        data: { status: 'CONFIRMED' },
      });
      if (claimed.count !== 1) {
        const now = await tx.assistantAction.findUnique({ where: { id } });
        throw now?.status === 'PENDING' || now?.status === 'EXPIRED' ? expired() : done();
      }
      if (def.stale && (await def.stale(ctx, payload, offerArg, tx))) throw new StaleSignal();
      const out = await def.confirm(tx, ctx, payload, selected);
      await tx.assistantAction.update({
        where: { id },
        data: {
          resultRef: out.result as Prisma.InputJsonValue,
          // Remember what was sent so a reload shows only those carriers ticked (select.sent).
          ...(shown && selected
            ? { payload: { ...(a.payload as Record<string, unknown>), [SELECT_KEY]: { ...(shown as ActionSelect), sent: selected, options: (shown as ActionSelect).options.map((o) => ({ ...o, selected: selected.includes(o.id) })) } } as Prisma.InputJsonValue }
            : {}),
        },
      });
      // The confirmation (and the card it answers) belong to the action's shipment, when this company can see it.
      const tripId = await visibleTripId(ctx.companyId, (out.result as { tripId?: unknown }).tripId, tx);
      await tx.assistantMessage.create({
        data: { conversationId: a.conversationId, role: 'assistant', content: `${out.result.message}.`, tripId },
      });
      // A card asked for in a shipment's chat or in General stays there; a Timeline one (a new booking) moves to its shipment.
      if (tripId && a.messageId) await tx.assistantMessage.updateMany({ where: { id: a.messageId, tripId: null, toolName: null }, data: { tripId } });
      return out;
    });
  } catch (e) {
    if (!(e instanceof StaleSignal)) throw e;
    await prisma.assistantAction.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    throw new HttpError(
      409,
      'ACTION_STALE',
      'This changed since it was prepared; ask the assistant to prepare it again.',
    );
  }
  // The change is committed and never undone: a failure here is logged, not reverted.
  try {
    await outcome.afterCommit?.({ actionId: id, conversationId: a.conversationId });
  } catch (e) {
    console.error('assistant action: audit or notification failed', def.kind, id, e);
  }
  return { status: 'CONFIRMED' as const, result: outcome.result };
}

const SWITCH_MODES = ['BROADCAST', 'CONTRACT'] as const;

/**
 * One tap on the booking card: Contract to Broadcast or back. Deterministic, no model. The offered switch is re-prepared with the
 * stored arguments (fresh carriers, notes, everyone ticked, default quote window); the old card is retired in the same
 * transaction that stores the new one, so only one can ever be confirmed. Nothing is booked.
 */
export async function switchAction(ctx: ToolContext, id: string, mode: unknown) {
  if (typeof mode !== 'string' || !(SWITCH_MODES as readonly string[]).includes(mode))
    throw new HttpError(400, 'INVALID_MODE', 'Mode must be BROADCAST or CONTRACT.');
  const a = await ownAction(ctx, id);
  if (a.kind !== 'CREATE_BOOKING') throw new HttpError(400, 'NOT_SWITCHABLE', 'This card cannot be switched.');
  if (a.status === 'EXPIRED' || (a.status === 'PENDING' && a.expiresAt.getTime() <= Date.now())) throw expired();
  if (a.status !== 'PENDING') throw done();
  const offered = switchOf(a);
  if (!offered || offered.mode !== mode) throw new HttpError(400, 'NOT_SWITCHABLE', 'That switch is not available on this card.');
  const def = actionFor(a.kind);
  const args = (a.payload as Record<string, unknown>)[ARGS_KEY] as Record<string, unknown> | undefined;
  if (!def || !args) throw new HttpError(400, 'NOT_SWITCHABLE', 'This card cannot be switched; ask the assistant to prepare it again.');

  const { carriers: _c, quoteWindowHours: _q, ...rest } = args;
  const prepared = await def.prepare({ ...ctx, conversationId: a.conversationId }, { ...rest, sourcingMode: mode });
  if ('prepared' in prepared) throw new HttpError(409, 'SWITCH_FAILED', String(prepared.error ?? 'That switch is not possible now.'));

  const count = prepared.select?.options.length ?? 0;
  const n = `**${count} ${count === 1 ? 'carrier' : 'carriers'}**`;
  const one = prepared.select?.options.find((o) => o.selected)?.name ?? 'the recommended carrier';
  const message =
    mode === 'BROADCAST'
      ? `Switched to **Broadcast**: I'll ask ${n} for quotes. Tap **${def.confirmLabel}** when ready.`
      : `Switched to **contract rates**: I'll offer it to **${one}** only. You can pick another carrier on the card. Tap **${def.confirmLabel}** when ready.`;
  const payload = {
    ...prepared.payload,
    ...(prepared.offerSnapshot ? { [OFFER_KEY]: prepared.offerSnapshot } : {}),
    ...(prepared.select ? { [SELECT_KEY]: prepared.select } : {}),
    ...(prepared.args ? { [ARGS_KEY]: prepared.args } : {}),
    ...(prepared.switch ? { [SWITCH_KEY]: prepared.switch } : {}),
  };
  const action = await prisma.$transaction(async (tx) => {
    // Retire the old card first: a confirm racing this loses (it claims PENDING the same way).
    const claimed = await tx.assistantAction.updateMany({
      where: { id, status: 'PENDING', expiresAt: { gt: new Date() } },
      data: { status: 'CANCELLED' },
    });
    if (claimed.count !== 1) throw done();
    // The new card is in the old one's chat.
    const at = await chatOf(tx, a.messageId);
    await cancelWaiting(tx, ctx, a.conversationId, at.tripId, a.kind);
    const msg = await tx.assistantMessage.create({ data: { conversationId: a.conversationId, role: 'assistant', content: message, ...at } });
    return tx.assistantAction.create({
      data: {
        conversationId: a.conversationId,
        companyId: ctx.companyId,
        userId: ctx.user.id,
        kind: a.kind,
        messageId: msg.id,
        payload: payload as Prisma.InputJsonValue,
        summary: prepared.lines as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + ACTION_TTL_MS),
      },
    });
  });
  await audit(ctx.user.id, 'ASSISTANT_BOOKING_SWITCH', { channel: 'assistant', from: offered.mode === 'BROADCAST' ? 'CONTRACT' : 'BROADCAST', to: mode, oldActionId: id, newActionId: action.id, carriers: count });
  return { action: toActionView(action), message };
}

/** The chat a stored message is in: its shipment, or General (marked), or neither. */
async function chatOf(db: Prisma.TransactionClient, messageId: string | null) {
  const m = messageId ? await db.assistantMessage.findUnique({ where: { id: messageId }, select: { tripId: true, toolName: true } }) : null;
  return { tripId: m?.tripId ?? null, toolName: m?.toolName ?? null };
}

export async function cancelAction(ctx: ToolContext, id: string) {
  const a = await ownAction(ctx, id);
  if (a.status !== 'PENDING') throw done();
  const r = await prisma.assistantAction.updateMany({
    where: { id, status: 'PENDING' },
    data: { status: 'CANCELLED' },
  });
  if (r.count === 0) throw done();
  await prisma.assistantMessage.create({
    data: {
      conversationId: a.conversationId,
      // The reply stays in the chat of the card it answers.
      ...(await chatOf(prisma, a.messageId)),
      role: 'assistant',
      content: `No problem, I've cancelled that${actionFor(a.kind)?.title ? ` (${actionFor(a.kind)!.title.toLowerCase()})` : ''}. Nothing was changed, and I'm here if you'd like to try something else.`,
    },
  });
  return { status: 'CANCELLED' as const };
}
