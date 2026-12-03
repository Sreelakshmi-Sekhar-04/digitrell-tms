import type { AssistantAction, Prisma } from '@prisma/client';
import { inr } from '../../utils/format.utils';
import { prisma } from '../../lib/prisma';
import { HttpError, notFound } from '../../errors/http-error';
import { insertTrip, readBooking, recordNewTrip } from '../trips/booking.service';
import { ACTION_TTL_MS, ACTION_TITLES } from './assistant.constants';
import type { ToolContext } from './tools/shipper.tools';

export type ActionStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
export interface SummaryLine {
  label: string;
  value: string;
}

/** The card the chat shows: what will happen if the user confirms. Never holds ids of other records. */
export function toActionView(a: AssistantAction) {
  const expired = a.status === 'PENDING' && a.expiresAt.getTime() <= Date.now();
  const result = a.status === 'CONFIRMED' ? (a.resultRef as { tripId: string; tripNumber: string } | null) : null;
  return {
    id: a.id,
    kind: a.kind as 'CREATE_BOOKING',
    title: ACTION_TITLES[a.kind] ?? 'Action',
    lines: a.summary as unknown as SummaryLine[],
    status: (expired ? 'EXPIRED' : a.status) as ActionStatus,
    expiresAt: a.expiresAt.toISOString(),
    ...(result ? { result } : {}),
  };
}
export const OFFERED_LABEL = 'Offered to';
export const offeredText = (name: string, rate: number) => `${name} at ${inr(rate)} (contract rate)`;
export type ActionView = ReturnType<typeof toActionView>;

/** Stores a prepared booking. A new one in the same conversation cancels the one still waiting. */
export async function savePendingBooking(
  ctx: ToolContext,
  payload: Record<string, unknown>,
  lines: SummaryLine[],
): Promise<ActionView> {
  if (!ctx.conversationId) throw new Error('No conversation for the action.');
  const conversationId = ctx.conversationId;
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
        kind: 'CREATE_BOOKING',
        payload: payload as Prisma.InputJsonValue,
        summary: lines as unknown as Prisma.InputJsonValue,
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

const done = () => new HttpError(409, 'ACTION_ALREADY_DONE', 'This action was already confirmed or cancelled.');
const expired = () =>
  new HttpError(409, 'ACTION_EXPIRED', 'This request expired. Ask the assistant to prepare it again.');

/**
 * Creates the booking for a prepared action, as the signed-in user, with the same checks as the booking
 * screen. The PENDING to CONFIRMED switch is a single conditional update, so a double click books once.
 */
export async function confirmAction(ctx: ToolContext, id: string) {
  const a = await ownAction(ctx, id);
  if (a.status === 'EXPIRED') throw expired();
  if (a.status !== 'PENDING') throw done();
  if (a.expiresAt.getTime() <= Date.now()) {
    await prisma.assistantAction.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
    throw expired();
  }
  // Same rules as the booking screen, run again now (the date, contracts or addresses may have changed).
  const booking = await readBooking(a.payload as Record<string, unknown>, ctx.companyId);
  const first = booking.candidates[0];
  const shown = (a.summary as unknown as SummaryLine[]).find((l) => l.label === OFFERED_LABEL)?.value ?? null;
  if (offeredText(first.carrierName, first.rate) !== shown) {
    await prisma.assistantAction.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    throw new HttpError(409, 'ACTION_STALE', 'The rate changed; ask the assistant to prepare the booking again.');
  }

  // One transaction: claim the action, create the trip, store the result. Either all of it or none.
  const trip = await prisma.$transaction(async (tx) => {
    const claimed = await tx.assistantAction.updateMany({
      where: { id, status: 'PENDING', expiresAt: { gt: new Date() } },
      data: { status: 'CONFIRMED' },
    });
    if (claimed.count !== 1) {
      const now = await tx.assistantAction.findUnique({ where: { id } });
      throw now?.status === 'PENDING' || now?.status === 'EXPIRED' ? expired() : done();
    }
    const created = await insertTrip(booking, { id: ctx.user.id, companyId: ctx.companyId }, tx);
    await tx.assistantAction.update({
      where: { id },
      data: { resultRef: { tripId: created.id, tripNumber: created.number } },
    });
    await tx.assistantMessage.create({
      data: { conversationId: a.conversationId, role: 'assistant', content: `Booked ${created.number}.` },
    });
    return created;
  });
  // The trip exists now and is never undone: a failure here is logged, not reverted.
  try {
    await recordNewTrip(trip, booking, ctx.user.id, 'assistant', { actionId: id, conversationId: a.conversationId });
  } catch (e) {
    console.error('assistant booking: audit or carrier notification failed', trip.id, e);
  }
  return { status: 'CONFIRMED' as const, result: { tripId: trip.id, tripNumber: trip.number } };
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
    data: { conversationId: a.conversationId, role: 'assistant', content: 'Cancelled. Nothing was booked.' },
  });
  return { status: 'CANCELLED' as const };
}
