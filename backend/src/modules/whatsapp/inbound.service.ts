import { createHash } from 'crypto';
import { Prisma, type TripStatus } from '@prisma/client';
import type { ExpenseType } from '../../constants/carrier.constants';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../errors/http-error';
import * as driver from '../driver/driver.service';
import { addExpense } from '../driver/driver-expense.service';
import type { DriverCtx } from '../driver/driver.service';
import { finishEvent } from './event-log.service';
import { isLive, parseIntent, TRIP_ACTIONS, type Intent, type IntentKind, type Pending } from './intent';
import { ACTION_LABEL, EXPENSE_ROWS, MSG, NEXT_BUTTONS, PHOTO_KIND_BUTTONS, PROBLEM_FALLBACK, PROBLEM_PHOTO_SENT } from './messages';
import { BTN } from './messages';
import { dropTemp, fetchMedia, loadTemp, parseAmount, podPhoto, receiptFile, storeTemp } from './media.service';
import { sendButtons, sendList, sendText, sendToNumber } from './outbound.service';
import { normalisePhone } from './phone';
import type { WatiMessageEvent } from './webhook.validation';

/**
 * A driver's WhatsApp message, acted on through the same driver services as the app. The driver is found by phone;
 * every action checks the trip is still theirs (ownTrip). Replies never carry money, the shipper's budget, rate or
 * freight, or anything the driver app does not show.
 */

/** Open trips, as the driver app's "current" and "upcoming" groups. */
const OPEN: TripStatus[] = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD'];
const PENDING_MS = 15 * 60_000;

type Trip = { id: string; number: string };
/** How the event ends: its outcome code and the trip it was about. */
type Result = { outcome: string; tripId?: string; status?: 'PROCESSED' | 'IGNORED' };

/** Active drivers whose stored phone is this number, however it was written (spaces, +91, 0), with their carrier's status. */
async function driversByPhone(phone: string) {
  const rows = await prisma.$queryRaw<{ id: string; name: string; carrierId: string; phone: string; carrierStatus: string }[]>`
    SELECT d."id", d."name", d."carrierId", d."phone", c."status" AS "carrierStatus"
    FROM "Driver" d JOIN "Company" c ON c."id" = d."carrierId"
    WHERE d."isActive" = true AND right(regexp_replace(d."phone", '[^0-9]', '', 'g'), 10) = ${phone.slice(-10)}`;
  return rows.filter((r) => normalisePhone(r.phone) === phone);
}

/** The generic reply to a number that is no driver: at most once a day per number, decided in one statement. */
async function unknownNumber(phone: string) {
  const hash = createHash('sha256').update(phone).digest('hex');
  const won = await prisma.$queryRaw<{ phoneHash: string }[]>`
    INSERT INTO "WhatsAppUnknownReply" ("phoneHash", "repliedAt") VALUES (${hash}, now())
    ON CONFLICT ("phoneHash") DO UPDATE SET "repliedAt" = EXCLUDED."repliedAt"
    WHERE "WhatsAppUnknownReply"."repliedAt" < now() - interval '24 hours'
    RETURNING "phoneHash"`;
  if (won.length) await sendToNumber(phone, MSG.unknownNumber, 'UNKNOWN_NUMBER');
}

const keptFile = (p: Pending | null) => (p && 'fileKey' in p && typeof p.fileKey === 'string' ? p.fileKey : null);

/**
 * Replaces the pending prompt in one locked step and returns the one it replaced. A kept photo that the new prompt
 * does not carry on is deleted (best effort), so no prompt can leave a stored file behind.
 */
async function setPending(driverId: string, pending: Pending | null): Promise<Pending | null> {
  const prev = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ pending: unknown }[]>`SELECT "pending" FROM "WhatsAppSession" WHERE "driverId" = ${driverId} FOR UPDATE`;
    await tx.whatsAppSession.update({ where: { driverId }, data: { pending: pending ?? Prisma.DbNull } });
    return (rows[0]?.pending ?? null) as Pending | null;
  });
  const old = keptFile(prev);
  if (old && old !== keptFile(pending)) await dropTemp(old);
  return prev;
}

/** Takes the pending prompt if it is still the one we read: only one message (of two at once) acts on it. */
async function takePending(driverId: string, pending: Pending) {
  const n = await prisma.whatsAppSession.updateMany({
    where: { driverId, pending: { equals: pending as unknown as Prisma.InputJsonValue } },
    data: { pending: Prisma.DbNull },
  });
  return n.count === 1;
}

/** A delay or breakdown prompt nobody answered in time is filed with a stock description; other prompts just lapse. */
async function settleExpired(ctx: DriverCtx, pending: Pending) {
  if (!(await takePending(ctx.driverId, pending))) return;
  // A photo nobody claimed is not kept.
  if ('fileKey' in pending && typeof pending.fileKey === 'string') await dropTemp(pending.fileKey);
  if (pending.kind !== 'AWAIT_PROBLEM_TEXT' || !('problemKind' in pending)) return;
  try {
    await driver.problem(ctx, pending.tripId!, { kind: pending.problemKind, description: PROBLEM_FALLBACK });
  } catch {
    console.error('[whatsapp] lapsed problem report not filed');
  }
}

const openTrips = (ctx: DriverCtx) =>
  prisma.trip.findMany({
    where: { carrierId: ctx.carrierId, driverId: ctx.driverId, status: { in: OPEN }, deliveredAt: null },
    select: { id: true, number: true, pickupAddress: { select: { city: true } }, dropAddress: { select: { city: true } } },
    orderBy: [{ pickupDate: 'asc' }, { createdAt: 'asc' }],
    take: 10,
  });

const tripList = (ctx: DriverCtx, trips: Awaited<ReturnType<typeof openTrips>>, body: string) =>
  sendList(
    ctx.driverId,
    body,
    MSG.chooseTrip,
    trips.map((t) => ({ title: t.number, description: `${t.pickupAddress?.city ?? '?'} → ${t.dropAddress?.city ?? '?'}` })),
  );

/**
 * The trip a message acts on: the number in the message, then the trip the buttons were last sent for, then the
 * driver's only open trip. With several and no pick, the driver is asked (and the asked action kept for the pick).
 * A trip found here is only a candidate: the action itself runs ownTrip.
 */
async function resolveTrip(ctx: DriverCtx, activeTripId: string | null, intent: Intent): Promise<Trip | Result> {
  if (intent.tripNumber) {
    const t = await prisma.trip.findUnique({ where: { number: intent.tripNumber }, select: { id: true, number: true } });
    if (t) return t;
    await sendText(ctx.driverId, null, MSG.notOnTrip(intent.tripNumber));
    return { outcome: 'NOT_ON_TRIP' };
  }
  if (activeTripId) {
    const t = await prisma.trip.findUnique({ where: { id: activeTripId }, select: { id: true, number: true, driverId: true, status: true, deliveredAt: true } });
    // Their own finished trip no longer steers anything; a trip taken from them still answers "no longer on".
    const mineAndDone = t?.driverId === ctx.driverId && (!OPEN.includes(t.status) || t.deliveredAt);
    if (t && !mineAndDone) return { id: t.id, number: t.number };
  }
  const trips = await openTrips(ctx);
  if (trips.length === 1) return trips[0]!;
  if (!trips.length) {
    await sendText(ctx.driverId, null, MSG.noTrips);
    return { outcome: 'NO_TRIPS' };
  }
  await setPending(ctx.driverId, { kind: 'AWAIT_TRIP_PICK', intent: intent.kind, typed: !!intent.typed, until: new Date(Date.now() + PENDING_MS).toISOString() });
  await tripList(ctx, trips, MSG.whichTrip);
  return { outcome: 'ASK_TRIP' };
}

/**
 * A service refusal as the driver hears it: 404 → no longer on the trip; 409 → the service's words; else a generic error.
 * The active trip is kept after a 404: another tap on an old button must be refused again, not land on another trip.
 */
async function refusal(ctx: DriverCtx, trip: Trip, err: unknown): Promise<Result> {
  if (err instanceof HttpError && err.status === 404) {
    await sendText(ctx.driverId, null, MSG.notOnTrip(trip.number));
    return { outcome: 'NOT_ON_TRIP', tripId: trip.id };
  }
  if (err instanceof HttpError && err.status === 409) {
    await sendText(ctx.driverId, trip.id, MSG.refused(err.message));
    return { outcome: 'WRONG_STATE', tripId: trip.id };
  }
  // Fixed line: the error text could carry trip or message details.
  console.error('[whatsapp] driver action failed');
  await sendText(ctx.driverId, trip.id, MSG.error);
  return { outcome: 'ERROR', tripId: trip.id };
}

const STEP = { REACHED_PICKUP: MSG.reachedPickup, LOADED: MSG.loaded, REACHED_DROP: MSG.reachedDrop } as const;

/** Runs one action on one trip through the driver service, then confirms and offers the next steps. */
async function act(ctx: DriverCtx, kind: IntentKind, trip: Trip): Promise<Result> {
  try {
    switch (kind) {
      case 'ACCEPT':
        await driver.acknowledge(ctx, trip.id);
        await sendText(ctx.driverId, trip.id, MSG.acknowledged(trip.number));
        await sendButtons(ctx.driverId, trip.id, MSG.nextStep(trip.number), NEXT_BUTTONS.ACCEPT);
        return { outcome: 'ACKNOWLEDGED', tripId: trip.id };
      case 'REJECT':
        await driver.declineAssignment(ctx, trip.id);
        await sendText(ctx.driverId, trip.id, MSG.declined(trip.number));
        return { outcome: 'DECLINED', tripId: trip.id };
      case 'REACHED_PICKUP':
      case 'LOADED':
      case 'REACHED_DROP':
        await driver.recordStep(ctx, trip.id, { type: kind, location: null, eta: null });
        await sendText(ctx.driverId, trip.id, STEP[kind](trip.number));
        if (kind === 'REACHED_DROP') {
          await sendText(ctx.driverId, trip.id, MSG.atDrop);
          await sendText(ctx.driverId, trip.id, MSG.podPrompt);
        } else await sendButtons(ctx.driverId, trip.id, MSG.nextStep(trip.number), NEXT_BUTTONS[kind]);
        return { outcome: `STEP_${kind}`, tripId: trip.id };
      case 'DELAY':
      case 'BREAKDOWN': {
        // Asked only on the road: before that, the service's own refusal, and no prompt.
        const t = await driver.ownTrip(ctx, trip.id);
        if (t.status !== 'IN_TRANSIT') throw new HttpError(409, 'WRONG_STATE', MSG.notOnRoad);
        await setPending(ctx.driverId, { kind: 'AWAIT_PROBLEM_TEXT', tripId: trip.id, problemKind: kind, until: new Date(Date.now() + PENDING_MS).toISOString() });
        await sendText(ctx.driverId, trip.id, MSG.askProblem);
        return { outcome: 'ASK_PROBLEM', tripId: trip.id };
      }
      default:
        return { outcome: 'UNKNOWN', tripId: trip.id, status: 'IGNORED' };
    }
  } catch (err) {
    return refusal(ctx, trip, err);
  }
}

/**
 * A trip action read from typed words: offered back as its button ("Did you mean: Loaded?"), never run. The trip must
 * still be this driver's; the buttons then belong to it (activeTripId), and only the tap acts.
 */
async function confirmAction(ctx: DriverCtx, kind: keyof typeof ACTION_LABEL, trip: Trip): Promise<Result> {
  try {
    await driver.ownTrip(ctx, trip.id);
  } catch (err) {
    return refusal(ctx, trip, err);
  }
  await sendButtons(ctx.driverId, trip.id, MSG.confirm(ACTION_LABEL[kind]), [ACTION_LABEL[kind], BTN.help]);
  return { outcome: 'CONFIRM', tripId: trip.id };
}

/** The description for an awaited delay or breakdown. */
async function describeProblem(ctx: DriverCtx, pending: Extract<Pending, { kind: 'AWAIT_PROBLEM_TEXT'; problemKind: string }>, text: string): Promise<Result> {
  if (!(await takePending(ctx.driverId, pending))) return { outcome: 'DUPLICATE', status: 'IGNORED' };
  const trip = await prisma.trip.findUnique({ where: { id: pending.tripId }, select: { id: true, number: true } });
  if (!trip) return { outcome: 'NOT_ON_TRIP' };
  try {
    await driver.problem(ctx, trip.id, { kind: pending.problemKind, description: text.slice(0, 500) });
    await sendText(ctx.driverId, trip.id, MSG.problemReported(trip.number, pending.problemKind));
    return { outcome: `PROBLEM_${pending.problemKind}`, tripId: trip.id };
  } catch (err) {
    return refusal(ctx, trip, err);
  }
}

/** A trip picked from the list (or typed alone): it becomes the active trip; a waiting action runs on it. */
async function pickTrip(ctx: DriverCtx, pending: Pending | null, tripNumber: string): Promise<Result> {
  const found = await prisma.trip.findUnique({ where: { number: tripNumber }, select: { id: true, number: true } });
  if (!found) {
    await sendText(ctx.driverId, null, MSG.notOnTrip(tripNumber));
    return { outcome: 'NOT_ON_TRIP' };
  }
  try {
    await driver.ownTrip(ctx, found.id);
  } catch (err) {
    return refusal(ctx, found, err);
  }
  await prisma.whatsAppSession.update({ where: { driverId: ctx.driverId }, data: { activeTripId: found.id } });
  if (pending?.kind === 'AWAIT_TRIP_PICK' && 'intent' in pending && (await takePending(ctx.driverId, pending)))
    return pending.typed ? confirmAction(ctx, pending.intent as keyof typeof ACTION_LABEL, found) : act(ctx, pending.intent, found);
  await sendText(ctx.driverId, found.id, MSG.picked(found.number));
  return { outcome: 'TRIP_PICKED', tripId: found.id };
}

/**
 * The trip a photo is for: the trip the buttons were last sent for (a delivered one still takes its POD), else the only
 * open trip, else the latest delivered one. With several open trips and no pick the driver is asked, and sends the photo again.
 */
async function mediaTrip(ctx: DriverCtx, activeTripId: string | null): Promise<Trip | Result> {
  if (activeTripId) {
    const t = await prisma.trip.findUnique({ where: { id: activeTripId }, select: { id: true, number: true, driverId: true, status: true } });
    const finishedOfTheirs = t?.driverId === ctx.driverId && !OPEN.includes(t.status) && t.status !== 'DELIVERED';
    if (t && !finishedOfTheirs) return { id: t.id, number: t.number };
  }
  const trips = await openTrips(ctx);
  if (trips.length === 1) return trips[0]!;
  if (trips.length > 1) {
    await sendText(ctx.driverId, null, MSG.whichTripForFile);
    return { outcome: 'ASK_TRIP' };
  }
  const done = await prisma.trip.findFirst({
    where: { carrierId: ctx.carrierId, driverId: ctx.driverId, status: 'DELIVERED' },
    orderBy: { deliveredAt: 'desc' },
    select: { id: true, number: true },
  });
  if (done) return done;
  await sendText(ctx.driverId, null, MSG.noTrips);
  return { outcome: 'NO_TRIPS' };
}

/** The driver sent a photo instead of describing a delay or breakdown: the report is filed now, with a stock description. */
async function fileProblemForPhoto(ctx: DriverCtx, prev: Extract<Pending, { kind: 'AWAIT_PROBLEM_TEXT'; problemKind: string }>) {
  try {
    const t = await prisma.trip.findUnique({ where: { id: prev.tripId }, select: { id: true, number: true } });
    await driver.problem(ctx, prev.tripId, { kind: prev.problemKind, description: PROBLEM_PHOTO_SENT });
    await sendText(ctx.driverId, prev.tripId, MSG.problemReported(t?.number ?? '', prev.problemKind));
  } catch {
    console.error('[whatsapp] problem report not filed');
  }
}

/** A photo or PDF: checked, kept for a moment, and the driver is asked what it is. Nothing is filed until they tap. */
async function receivePhoto(ctx: DriverCtx, activeTripId: string | null, messageId: string): Promise<Result> {
  const trip = await mediaTrip(ctx, activeTripId);
  if ('outcome' in trip) return trip;
  try {
    await driver.ownTrip(ctx, trip.id);
  } catch (err) {
    return refusal(ctx, trip, err);
  }
  const f = await fetchMedia(messageId);
  if (!f.ok) {
    const [text, outcome] =
      f.reason === 'TOO_LARGE' ? [MSG.mediaTooLarge, 'MEDIA_TOO_LARGE'] : f.reason === 'BAD_TYPE' ? [MSG.mediaBadType, 'MEDIA_BAD_TYPE'] : [MSG.mediaFetchFailed, 'MEDIA_FETCH_FAILED'];
    await sendText(ctx.driverId, trip.id, text);
    return { outcome, tripId: trip.id };
  }
  const fileKey = await storeTemp(ctx.driverId, f.buffer, f.ext);
  try {
    // One locked swap: of two photos at once, the later one wins and the other file is deleted by it.
    const prev = await setPending(ctx.driverId, { kind: 'AWAIT_PHOTO_KIND', tripId: trip.id, fileKey, ext: f.ext, mimeType: f.mimeType, until: new Date(Date.now() + PENDING_MS).toISOString() });
    if (prev && isLive(prev) && prev.kind === 'AWAIT_PROBLEM_TEXT' && 'problemKind' in prev) await fileProblemForPhoto(ctx, prev);
    else if (prev && isLive(prev) && keptFile(prev)) await sendText(ctx.driverId, trip.id, MSG.latestPhoto);
    await sendButtons(ctx.driverId, trip.id, MSG.whatIsThis(trip.number), PHOTO_KIND_BUTTONS);
  } catch (err) {
    await dropTemp(fileKey);
    throw err;
  }
  return { outcome: 'PHOTO_RECEIVED', tripId: trip.id };
}

type Kept = Extract<Pending, { kind: 'AWAIT_PHOTO_KIND' | 'AWAIT_EXPENSE_TYPE' }>;
const isKept = (p: Pending | null, kind: string): p is Kept => p?.kind === kind && 'fileKey' in p;
const later = () => new Date(Date.now() + PENDING_MS).toISOString();

/** The tap on POD, Receipt or Other for the kept photo. */
async function photoKind(ctx: DriverCtx, pending: Pending | null, label: string): Promise<Result> {
  if (!isKept(pending, 'AWAIT_PHOTO_KIND')) {
    await sendText(ctx.driverId, null, MSG.notUnderstood);
    return { outcome: 'NOT_UNDERSTOOD' };
  }
  if (!(await takePending(ctx.driverId, pending))) return { outcome: 'DUPLICATE', status: 'IGNORED' };
  const trip = await prisma.trip.findUnique({ where: { id: pending.tripId }, select: { id: true, number: true } });
  const choice = label.toLowerCase();
  if (!trip || choice === BTN.other.toLowerCase()) {
    await dropTemp(pending.fileKey);
    if (!trip) return { outcome: 'NOT_ON_TRIP' };
    await sendText(ctx.driverId, trip.id, MSG.otherKind);
    return { outcome: 'PHOTO_OTHER', tripId: trip.id };
  }
  if (choice === BTN.receipt.toLowerCase()) {
    await setPending(ctx.driverId, { ...pending, kind: 'AWAIT_EXPENSE_TYPE', until: later() });
    await sendList(ctx.driverId, MSG.expenseTypeBody, MSG.expenseTypeButton, EXPENSE_ROWS.map((r) => ({ title: r.title })), MSG.expenseTypeSection);
    return { outcome: 'ASK_EXPENSE_TYPE', tripId: trip.id };
  }
  try {
    const buffer = await loadTemp(pending.fileKey);
    await driver.uploadDriverPod(ctx, trip.id, podPhoto(buffer, pending.mimeType, pending.ext), 'Sent on WhatsApp');
    await sendText(ctx.driverId, trip.id, MSG.podReceived(trip.number));
    return { outcome: 'POD_UPLOADED', tripId: trip.id };
  } catch (err) {
    return refusal(ctx, trip, err);
  } finally {
    await dropTemp(pending.fileKey);
  }
}

/** The tapped expense type: next the amount, typed. */
async function expenseType(ctx: DriverCtx, pending: Pending | null, title: string): Promise<Result> {
  const row = EXPENSE_ROWS.find((r) => r.title.toLowerCase() === title.toLowerCase());
  if (!isKept(pending, 'AWAIT_EXPENSE_TYPE') || !row) {
    await sendText(ctx.driverId, null, MSG.notUnderstood);
    return { outcome: 'NOT_UNDERSTOOD' };
  }
  if (!(await takePending(ctx.driverId, pending))) return { outcome: 'DUPLICATE', status: 'IGNORED' };
  await setPending(ctx.driverId, { ...pending, kind: 'AWAIT_EXPENSE_AMOUNT', expenseType: row.type, until: later() });
  await sendText(ctx.driverId, pending.tripId, MSG.askAmount);
  return { outcome: 'ASK_EXPENSE_AMOUNT', tripId: pending.tripId };
}

/** The typed amount for the kept receipt. Anything else is asked for again; the prompt stays. */
async function addReceipt(ctx: DriverCtx, pending: Extract<Pending, { kind: 'AWAIT_EXPENSE_AMOUNT'; expenseType: string }>, text: string): Promise<Result> {
  const amount = parseAmount(text);
  if (amount === null) {
    await sendText(ctx.driverId, pending.tripId, MSG.badAmount);
    return { outcome: 'BAD_AMOUNT', tripId: pending.tripId };
  }
  if (!(await takePending(ctx.driverId, pending))) return { outcome: 'DUPLICATE', status: 'IGNORED' };
  const trip = await prisma.trip.findUnique({ where: { id: pending.tripId }, select: { id: true, number: true } });
  if (!trip) {
    await dropTemp(pending.fileKey);
    return { outcome: 'NOT_ON_TRIP' };
  }
  try {
    const buffer = await loadTemp(pending.fileKey);
    await addExpense(ctx, trip.id, { type: pending.expenseType as ExpenseType, amount, note: 'Sent on WhatsApp' }, receiptFile(buffer, pending.mimeType, pending.ext));
    await sendText(ctx.driverId, trip.id, MSG.expenseAdded(trip.number, amount));
    return { outcome: 'EXPENSE_ADDED', tripId: trip.id };
  } catch (err) {
    return refusal(ctx, trip, err);
  } finally {
    await dropTemp(pending.fileKey);
  }
}

async function dispatch(ctx: DriverCtx, activeTripId: string | null, pending: Pending | null, intent: Intent, e: WatiMessageEvent): Promise<Result> {
  if (TRIP_ACTIONS.includes(intent.kind)) {
    const trip = await resolveTrip(ctx, activeTripId, intent);
    if ('outcome' in trip) return trip;
    return intent.typed ? confirmAction(ctx, intent.kind as keyof typeof ACTION_LABEL, trip) : act(ctx, intent.kind, trip);
  }
  switch (intent.kind) {
    case 'PICK_TRIP':
      return pickTrip(ctx, pending, intent.tripNumber!);
    case 'TEXT':
      if (pending?.kind === 'AWAIT_PROBLEM_TEXT' && 'problemKind' in pending) return describeProblem(ctx, pending, intent.text ?? '');
      if (pending?.kind === 'AWAIT_EXPENSE_AMOUNT' && 'expenseType' in pending) return addReceipt(ctx, pending, intent.text ?? '');
      await sendText(ctx.driverId, null, MSG.notUnderstood);
      return { outcome: 'NOT_UNDERSTOOD' };
    case 'HELP':
      await sendText(ctx.driverId, null, MSG.help);
      return { outcome: 'HELP' };
    case 'TRIPS': {
      const trips = await openTrips(ctx);
      if (!trips.length) await sendText(ctx.driverId, null, MSG.noTrips);
      else await tripList(ctx, trips, MSG.tripsBody);
      return { outcome: 'TRIPS' };
    }
    case 'MEDIA':
      return receivePhoto(ctx, activeTripId, e.whatsappMessageId ?? e.id);
    case 'PHOTO_KIND':
      return photoKind(ctx, pending, intent.text ?? '');
    case 'EXPENSE_TYPE':
      return expenseType(ctx, pending, intent.text ?? '');
    default:
      await sendText(ctx.driverId, null, MSG.notUnderstood);
      return { outcome: 'NOT_UNDERSTOOD' };
  }
}

/** Marks the session window open. Two first messages at once race on the create: the loser updates. */
async function touchSession(driverId: string, now: Date) {
  const up = () => prisma.whatsAppSession.upsert({ where: { driverId }, create: { driverId, lastInboundAt: now }, update: { lastInboundAt: now } });
  try {
    return await up();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return up();
    throw e;
  }
}

/** Entry point from the webhook, once the event is claimed. Finishes the event with an outcome code. */
export async function handleInbound(e: WatiMessageEvent, eventId: string): Promise<void> {
  const phone = normalisePhone(e.waId ?? '');
  if (!phone) return finishEvent(eventId, 'IGNORED', 'NO_NUMBER');
  const found = await driversByPhone(phone);
  if (!found.length) {
    await unknownNumber(phone);
    return finishEvent(eventId, 'PROCESSED', 'UNKNOWN_NUMBER');
  }
  // Two drivers on one number: nobody is picked, nothing is said.
  if (found.length > 1) return finishEvent(eventId, 'IGNORED', 'AMBIGUOUS_NUMBER');
  // A carrier suspended by DigitRell loses the app; on WhatsApp its drivers are an unknown number: nothing acts, no trip data.
  if (found[0]!.carrierStatus === 'SUSPENDED') {
    await unknownNumber(phone);
    return finishEvent(eventId, 'PROCESSED', 'CARRIER_SUSPENDED');
  }

  const ctx = driver.whatsappCtx(found[0]!);
  const now = new Date();
  const session = await touchSession(ctx.driverId, now);
  let pending = (session.pending ?? null) as Pending | null;
  if (pending && !isLive(pending, now.getTime())) {
    await settleExpired(ctx, pending);
    pending = null;
  }
  const r = await dispatch(ctx, session.activeTripId, pending, parseIntent(e, { pending }), e);
  await finishEvent(eventId, r.status ?? 'PROCESSED', r.outcome, { driverId: ctx.driverId, carrierId: ctx.carrierId, tripId: r.tripId });
}
