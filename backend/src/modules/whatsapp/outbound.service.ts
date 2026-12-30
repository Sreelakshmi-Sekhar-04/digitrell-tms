import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { maskPhone, watiConfig, watiPost } from '../../lib/wati';
import { whenText } from '../notifications/notification.service';
import { normalisePhone } from './phone';
import { assignedParams } from './messages';

const P = '/conversations/messages';
const SESSION_MS = 24 * 3600_000;

/** What the assignment message needs of a trip (a loaded TripFull fits). */
export interface AssignedTripFacts {
  id: string;
  number: string;
  pickupDate: Date | null;
  reportingAt?: Date | null;
  pickupEta?: Date | null;
  pickupAddress?: { city: string } | null;
  dropAddress?: { city: string } | null;
}

type Outcome = { state: string; error: string | null; watiMessageId: string | null };

/** Wati's answer carries an id only sometimes (recipients[0].id, message_id or message.id); otherwise null. */
function messageId(data: unknown): string | null {
  const d = data as { recipients?: { id?: unknown }[]; message_id?: unknown; message?: { id?: unknown } } | null;
  const id = d?.recipients?.[0]?.id ?? d?.message_id ?? d?.message?.id;
  return typeof id === 'string' && id ? id : null;
}

async function activeDriverPhone(driverId: string): Promise<string | null> {
  const d = await prisma.driver.findFirst({ where: { id: driverId, isActive: true }, select: { phone: true } });
  return d ? normalisePhone(d.phone) : null;
}

const finish = (id: string, o: Outcome) =>
  prisma.whatsAppOutbox.update({ where: { id }, data: { state: o.state, error: o.error, watiMessageId: o.watiMessageId } });

/** Sends an approved template. Only `success: true` counts as taken: an empty or odd 200 body is FAILED. */
async function sendTemplate(name: string, broadcast: string, phone: string, outboxId: string, params: { name: string; value: string }[]): Promise<Outcome> {
  const r = await watiPost<{ success?: boolean }>('/messageTemplates/send', {
    template_name: name,
    broadcast_name: broadcast,
    channel: env.wati.channel,
    recipients: [{ phone_number: phone, local_message_id: outboxId, custom_params: params }],
  });
  if (r.error === 'NOT_CONFIGURED') return { state: 'NOT_CONFIGURED', error: null, watiMessageId: null };
  if (r.ok && r.data?.success === true) return { state: 'ACCEPTED', error: null, watiMessageId: messageId(r.data) };
  return { state: 'FAILED', error: r.error ?? 'WATI_REJECTED', watiMessageId: null };
}

const setActiveTrip = (driverId: string, tripId: string) =>
  prisma.whatsAppSession.upsert({ where: { driverId }, create: { driverId, activeTripId: tripId }, update: { activeTripId: tripId } });

/**
 * Tells a driver on WhatsApp that a trip is assigned (approved template, so it works outside the 24 h window).
 * One send per driver, trip and truck. Never throws: a failure is recorded in the outbox and the assignment stands.
 */
export async function notifyAssignedWhatsApp(driverId: string, trip: AssignedTripFacts, truckNumber: string): Promise<void> {
  try {
    const phone = await activeDriverPhone(driverId);
    if (!phone) return;
    let row;
    try {
      row = await prisma.whatsAppOutbox.create({
        data: { kind: 'TRIP_ASSIGNED', driverId, tripId: trip.id, dedupeKey: `${driverId}:${trip.id}:${truckNumber}`, template: env.wati.tplAssigned, phoneMasked: maskPhone(phone) },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return; // already sent for this truck
      throw e;
    }
    const at = trip.reportingAt ?? trip.pickupEta;
    const pickup = (await prisma.trip.findUnique({ where: { id: trip.id }, select: { pickupAddress: { select: { name: true, line1: true, city: true } } } }))?.pickupAddress;
    const out = await sendTemplate(
      env.wati.tplAssigned,
      `trip_assigned_${trip.number}`,
      phone,
      row.id,
      assignedParams({
        tripNumber: trip.number,
        route: `${trip.pickupAddress?.city ?? '?'} → ${trip.dropAddress?.city ?? '?'}`,
        reportingTime: at ? whenText(at) : whenText(trip.pickupDate, false),
        truckNumber,
        pickupAddress: pickup ? [pickup.name, pickup.line1, pickup.city].join(', ') : '',
      }),
    );
    await finish(row.id, out);
    if (out.state === 'ACCEPTED') await setActiveTrip(driverId, trip.id);
  } catch (e) {
    console.error('WhatsApp assignment notice failed:', (e as Error)?.message);
  }
}

/** One session message (text or buttons) inside the 24 h window; text may fall back to the update template. */
async function sendInSession(
  driverId: string,
  tripId: string | null,
  kind: string,
  session: { path: string; body: (phone: string) => unknown },
  fallbackText: string | null,
  makeActive: boolean,
) {
  try {
    const phone = await activeDriverPhone(driverId);
    if (!phone) return;
    const row = await prisma.whatsAppOutbox.create({ data: { kind, driverId, tripId, phoneMasked: maskPhone(phone) } });
    if (!watiConfig().ok) return void (await finish(row.id, { state: 'NOT_CONFIGURED', error: null, watiMessageId: null }));
    const s = await prisma.whatsAppSession.findUnique({ where: { driverId } });
    const open = !!s?.lastInboundAt && Date.now() - s.lastInboundAt.getTime() <= SESSION_MS;
    let out: Outcome;
    if (open) {
      const r = await watiPost(session.path, session.body(phone));
      out = r.ok ? { state: 'ACCEPTED', error: null, watiMessageId: messageId(r.data) } : { state: r.error === 'NOT_CONFIGURED' ? 'NOT_CONFIGURED' : 'FAILED', error: r.error === 'NOT_CONFIGURED' ? null : r.error, watiMessageId: null };
    } else if (fallbackText !== null && env.wati.tplUpdate) {
      await prisma.whatsAppOutbox.update({ where: { id: row.id }, data: { template: env.wati.tplUpdate } });
      out = await sendTemplate(env.wati.tplUpdate, `trip_update_${row.id}`, phone, row.id, [{ name: 'message', value: fallbackText }]);
    } else out = { state: 'SKIPPED_NO_SESSION', error: null, watiMessageId: null };
    await finish(row.id, out);
    if (makeActive && tripId && out.state === 'ACCEPTED') await setActiveTrip(driverId, tripId);
  } catch (e) {
    console.error('WhatsApp session message failed:', (e as Error)?.message);
  }
}

/** A text to the driver: in the session window, else the update template when one is set, else skipped. Never throws. */
export const sendText = (driverId: string, tripId: string | null, text: string, kind = 'REPLY') =>
  sendInSession(driverId, tripId, kind, { path: `${P}/text`, body: (phone) => ({ target: phone, text }) }, text, false);

/** 1 to 3 buttons of 1 to 20 characters. In the session window only. The step buttons then belong to `tripId`. */
export function sendButtons(driverId: string, tripId: string, body: string, buttons: string[]) {
  if (buttons.length < 1 || buttons.length > 3 || buttons.some((b) => b.length < 1 || b.length > 20)) throw new Error('Buttons: 1 to 3, each 1 to 20 characters');
  return sendInSession(
    driverId,
    tripId,
    'REPLY',
    { path: `${P}/interactive`, body: (phone) => ({ target: phone, type: 'buttons', button_message: { body, buttons: buttons.map((text) => ({ text })) } }) },
    null,
    true,
  );
}

/** For callers that must not wait on Wati. */
export const inBackground = (p: Promise<unknown>) => void p.catch((e) => console.error('WhatsApp send failed:', (e as Error)?.message));
