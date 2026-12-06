import type { AssistantAction, Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError, notFound } from '../../errors/http-error';
import { ACTION_TTL_MS } from './assistant.constants';
import { actionFor } from './actions/registry';
import type {
  ActionDefinition,
  ActionResult,
  ActionStatus,
  ActionView,
  PreparedAction,
  SummaryLine,
  ToolContext,
} from './assistant.types';

/** Where the offer the user was shown is kept inside the stored payload; stripped before the action module sees it. */
const OFFER_KEY = '_offer';

/** Rows confirmed before results carried a message: build one so old conversations still render. */
function resultOf(ref: unknown): ActionResult | undefined {
  if (!ref || typeof ref !== 'object') return undefined;
  const r = ref as Record<string, unknown>;
  if (typeof r.message === 'string') return r as ActionResult;
  if (typeof r.tripNumber === 'string')
    return { ...r, message: `Booked ${r.tripNumber}`, ...(r.tripId ? { href: `/shipments/${String(r.tripId)}` } : {}) };
  return undefined;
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
  };
}

/** Stores a prepared action. A new one in the same conversation cancels the one still waiting. */
export async function savePendingAction(
  ctx: ToolContext,
  def: ActionDefinition,
  prepared: PreparedAction,
): Promise<ActionView> {
  if (!ctx.conversationId) throw new Error('No conversation for the action.');
  const conversationId = ctx.conversationId;
  const payload = prepared.offerSnapshot
    ? { ...prepared.payload, [OFFER_KEY]: prepared.offerSnapshot }
    : prepared.payload;
  const [, action] = await prisma.$transaction([
    prisma.assistantAction.updateMany({
      where: { conversationId, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    }),
    prisma.assistantAction.create({
      data: {
        conversationId,
        companyId: ctx.companyId,
        userId: ctx.user.id,
        kind: def.kind,
        payload: payload as Prisma.InputJsonValue,
        summary: prepared.lines as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + ACTION_TTL_MS),
      },
    }),
  ]);
  return toActionView(action);
}

/** Only the owner (same user and company) can see or act on an action; anyone else gets a 404. */
async function ownAction(ctx: ToolContext, id: string) {
  const a = await prisma.assistantAction.findFirst({ where: { id, companyId: ctx.companyId, userId: ctx.user.id } });
  if (!a) throw notFound('That action no longer exists.');
  return a;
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
export async function confirmAction(ctx: ToolContext, id: string) {
  const a = await ownAction(ctx, id);
  if (a.status === 'EXPIRED') throw expired();
  if (a.status !== 'PENDING') throw done();
  if (a.expiresAt.getTime() <= Date.now()) {
    await prisma.assistantAction.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
    throw expired();
  }
  const def = actionFor(a.kind);
  if (!def) throw notFound('That action no longer exists.');
  const { [OFFER_KEY]: offer, ...payload } = a.payload as Record<string, unknown>;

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
      const out = await def.confirm(tx, ctx, payload);
      await tx.assistantAction.update({ where: { id }, data: { resultRef: out.result as Prisma.InputJsonValue } });
      await tx.assistantMessage.create({
        data: { conversationId: a.conversationId, role: 'assistant', content: `${out.result.message}.` },
      });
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
      role: 'assistant',
      content: `Cancelled. ${actionFor(a.kind)?.title ?? 'The action'}: nothing was changed.`,
    },
  });
  return { status: 'CANCELLED' as const };
}
