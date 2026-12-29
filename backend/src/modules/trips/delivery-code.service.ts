import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { sendSms } from '../../lib/sms';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import { notifyShipper } from '../notifications/notification.service';
import { auditWith, inTx, type After, type Db } from './trip.tx';

/**
 * Delivery code (OTP): proof that the truck reached the consignee (or, after a refused delivery the shipper sent
 * back, the consignor). When the driver records "Reached drop" a 6-digit code and a one-time confirmation link go by
 * SMS to that person, never to the carrier. The driver enters the code to mark the shipment delivered, or the
 * consignee confirms through the link. Only an HMAC of the code and a SHA-256 of the link token are stored.
 * The code expires after 10 minutes and allows 5 wrong tries; a new one can be sent once a minute.
 * Without an SMS gateway, development keeps the SMS text for the shipper's page; production sends nothing and the
 * shipper confirms receipt by hand (with a note). Verifying the code never accepts the POD: that stays separate.
 */

export const DELIVERY_CODE_LENGTH = 6;
export const DELIVERY_CODE_TRIES = 5;
export const DELIVERY_CODE_RESEND_SECONDS = 60;
export const DELIVERY_CODE_MINUTES = 10;
/** The consignee's confirmation link stays usable this long (while the truck is at the drop). */
export const DELIVERY_LINK_HOURS = 24;

const conflict = (code: string, message: string) => new HttpError(409, code, message);

const secret = () => {
  if (!env.deliveryOtpSecret) throw new HttpError(500, 'CONFIG', 'DELIVERY_OTP_SECRET is not set.');
  return env.deliveryOtpSecret;
};
const codeHash = (tripId: string, code: string) =>
  createHmac('sha256', secret()).update(`${tripId}:${code}`).digest('hex');
export const linkHash = (token: string) => createHash('sha256').update(token).digest('hex');
const sameHex = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

type Contact = { contactName: string | null; contactPhone: string | null } | null;

type CodeTrip = {
  id: string;
  number: string;
  shipperId: string;
  status: string;
  truckNumber: string | null;
  receiverContact: string | null;
  returnToConsignor: boolean;
  pickupAddress: Contact;
  dropAddress: Contact;
  deliveryOtpHash: string | null;
  deliveryOtpSentAt: Date | null;
  deliveryOtpExpiresAt: Date | null;
  deliveryOtpTries: number;
  deliveryCheckedAt: Date | null;
};

/** Who receives the code: the consignee (receiver on the booking, else the delivery location), or the consignor on a return. */
export function recipientPhone(
  t: Pick<CodeTrip, 'receiverContact' | 'dropAddress' | 'pickupAddress' | 'returnToConsignor'>,
) {
  if (t.returnToConsignor) return t.pickupAddress?.contactPhone ?? null;
  const fromReceiver = (t.receiverContact ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
  if (/^[6-9]\d{9}$/.test(fromReceiver)) return `+91${fromReceiver}`;
  return t.dropAddress?.contactPhone ?? null;
}

/** "+91 ••••• •3210". */
export const maskPhone = (p: string | null) => (p ? `+91 ••••• •${p.slice(-4)}` : null);

export const codeTripSelect = {
  id: true,
  number: true,
  shipperId: true,
  carrierId: true,
  status: true,
  truckNumber: true,
  receiverContact: true,
  returnToConsignor: true,
  pickupAddress: { select: { contactName: true, contactPhone: true } },
  dropAddress: { select: { contactName: true, contactPhone: true } },
  deliveryOtpHash: true,
  deliveryOtpSentAt: true,
  deliveryOtpExpiresAt: true,
  deliveryOtpTries: true,
  deliveryCheckedAt: true,
} as const;

/**
 * A new code and link (the earlier ones stop working). The hashes are written in the caller's transaction; the
 * SMS goes after it commits, so a slow gateway never holds the transaction or rolls it back.
 */
export async function sendDeliveryCodeTx(db: Db, trip: CodeTrip, by: string): Promise<After> {
  const code = String(randomInt(0, 10 ** DELIVERY_CODE_LENGTH)).padStart(DELIVERY_CODE_LENGTH, '0');
  const token = randomBytes(24).toString('base64url');
  const now = Date.now();
  await db.trip.update({
    where: { id: trip.id },
    data: {
      deliveryOtpHash: codeHash(trip.id, code),
      deliveryOtpSentAt: new Date(now),
      deliveryOtpExpiresAt: new Date(now + DELIVERY_CODE_MINUTES * 60_000),
      deliveryOtpTries: 0,
      deliveryLinkHash: linkHash(token),
      deliveryLinkExpiresAt: new Date(now + DELIVERY_LINK_HOURS * 3600_000),
      deliveryDevSms: null,
    },
  });
  const phone = recipientPhone(trip);
  return async (meta) => {
    const text =
      `DigitRell: delivery code ${code} for ${trip.number}${trip.truckNumber ? ` (truck ${trip.truckNumber})` : ''}. ` +
      `Give it to the driver only after unloading and counting. Valid ${DELIVERY_CODE_MINUTES} min. ` +
      `Or confirm here: ${env.appUrl}/deliver/${token}`;
    const sms = phone ? await sendSms(phone, text) : { sent: false, devText: env.isProduction ? null : text };
    if (sms.devText) await prisma.trip.update({ where: { id: trip.id }, data: { deliveryDevSms: sms.devText } });
    // Neither the code nor the link goes into the audit log or a notification.
    await auditWith(meta)(
      by,
      sms.sent ? 'DELIVERY_CODE_SENT' : 'DELIVERY_CODE_NOT_SENT',
      {
        to: maskPhone(phone) ?? 'no mobile on the booking',
        sms: sms.sent ? 'sent' : phone ? 'no SMS gateway' : 'no mobile',
      },
      { tripId: trip.id },
    );
    if (!sms.sent)
      await notifyShipper(trip.shipperId, {
        kind: 'DELIVERY_CODE',
        tripId: trip.id,
        title: `${trip.number}: truck at the ${trip.returnToConsignor ? 'consignor' : 'consignee'}, code not delivered`,
        body: phone
          ? 'No SMS could be sent. Confirm receipt on the trip page once the goods are received.'
          : 'There is no mobile number for the receiver. Confirm receipt on the trip page once the goods are received.',
      });
  };
}

/** The truck must be at the drop: in transit with "Reached drop" recorded since the last delivery attempt. */
export async function reachedDropSinceAttempt(db: Db | typeof prisma, tripId: string) {
  const rows = await db.auditLog.findMany({
    where: { tripId, action: { in: ['TRACK_REACHED_DROP', 'DELIVERY_REATTEMPT'] } },
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { action: true },
  });
  return rows[0]?.action === 'TRACK_REACHED_DROP';
}

async function atDrop(db: Db, t: CodeTrip) {
  if (t.status !== 'IN_TRANSIT')
    throw conflict('WRONG_STATE', 'A delivery code is only used while the truck is at the drop.');
  if (t.deliveryCheckedAt) throw conflict('ALREADY_CONFIRMED', 'This delivery is already confirmed.');
  if (!(await reachedDropSinceAttempt(db, t.id)))
    throw conflict('OUT_OF_ORDER', 'The driver has not recorded “Reached drop” yet.');
}

/** Send a new code and link (shipper or carrier; the code still goes only to the consignee). Once a minute. */
export async function resendDeliveryCode(
  tripId: string,
  by: string,
  owner: { shipperId?: string; carrierId?: string },
) {
  await inTx(async (db) => {
    const t = await db.trip.findFirst({ where: { id: tripId, ...owner }, select: codeTripSelect });
    if (!t) throw notFound('That shipment no longer exists.');
    await atDrop(db, t);
    if (t.deliveryOtpSentAt && Date.now() - t.deliveryOtpSentAt.getTime() < DELIVERY_CODE_RESEND_SECONDS * 1000)
      throw conflict('TOO_SOON', 'A code was just sent. Wait a minute before sending another.');
    return sendDeliveryCodeTx(db, t, by);
  });
}

/** The shipper confirms receipt without the code (no SMS, consignee unreachable); a note is required. */
export async function confirmWithoutCode(tripId: string, shipperId: string, actor: { id: string }, note: string) {
  await inTx(async (db) => {
    const t = await db.trip.findFirst({ where: { id: tripId, shipperId }, select: codeTripSelect });
    if (!t) throw notFound('That shipment no longer exists.');
    await atDrop(db, t);
    await db.trip.update({
      where: { id: t.id },
      data: { ...CLEARED, deliveryCheckedAt: new Date(), deliveryCheckedBy: 'SHIPPER', deliveryCheckNote: note },
    });
    return async (meta) => {
      await auditWith(meta)(actor.id, 'DELIVERY_CONFIRMED_BY_SHIPPER', { note }, { tripId: t.id });
    };
  });
}

/** Clears the code and link (used once, or no longer valid). */
export const CLEARED = {
  deliveryOtpHash: null,
  deliveryOtpExpiresAt: null,
  deliveryLinkHash: null,
  deliveryLinkExpiresAt: null,
  deliveryDevSms: null,
};

/** Back to "no code": a new delivery attempt after a refusal, or the refusal itself. */
export const RESET_DELIVERY_CHECK = {
  ...CLEARED,
  deliveryOtpSentAt: null,
  deliveryOtpTries: 0,
  deliveryCheckedAt: null,
  deliveryCheckedBy: null,
  deliveryCheckNote: null,
};

/** The reasons a code cannot be tried at all (no try is counted); returns the typed digits and the code's hash. */
function readTry(t: CodeTrip, code: string | null) {
  if (!t.deliveryOtpHash || !t.deliveryOtpExpiresAt)
    throw conflict('NO_DELIVERY_CODE', 'No delivery code is active. Use “Send the code again”.');
  if (t.deliveryOtpTries >= DELIVERY_CODE_TRIES) throw locked();
  if (t.deliveryOtpExpiresAt.getTime() < Date.now())
    throw conflict('DELIVERY_CODE_EXPIRED', 'The delivery code has expired. Send a new code to the consignee.');
  const typed = (code ?? '').replace(/\D/g, '');
  if (!typed) throw badRequest('Enter the delivery code.', { otp: 'Enter the delivery code the consignee received.' });
  return { hash: t.deliveryOtpHash, right: sameHex(codeHash(t.id, typed), t.deliveryOtpHash) };
}

const locked = () => conflict('DELIVERY_CODE_LOCKED', 'Too many wrong codes. Send a new code to the consignee.');

const wrongCode = (left: number) =>
  badRequest('The delivery code is wrong.', {
    otp: left > 0 ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Wrong code. Send a new code.',
  });

/**
 * Counts a try at the delivery code. Call it BEFORE the delivery's transaction locks the trip row: it writes on its
 * own connection, so the count stays when the request is refused, and it would wait on that lock until the
 * transaction timed out. One update claims the try only while one is left, so parallel guesses never pass the limit;
 * the right code gives its try back.
 */
export async function claimDeliveryTry(tripId: string, code: string | null): Promise<void> {
  const t = await prisma.trip.findUniqueOrThrow({ where: { id: tripId }, select: codeTripSelect });
  if (t.deliveryCheckedAt) return;
  const { hash, right } = readTry(t, code);
  const [claim] = await prisma.$queryRaw<{ tries: number }[]>`
    UPDATE "Trip" SET "deliveryOtpTries" = "deliveryOtpTries" + 1
    WHERE id = ${tripId} AND "deliveryOtpHash" = ${hash} AND "deliveryOtpTries" < ${DELIVERY_CODE_TRIES}
    RETURNING "deliveryOtpTries" AS tries`;
  // Nothing claimed: other requests used the last tries, or the code was replaced or used in the meantime.
  if (!claim) return claimDeliveryTry(tripId, code);
  if (!right) throw wrongCode(DELIVERY_CODE_TRIES - claim.tries);
  await prisma.trip.updateMany({
    where: { id: tripId, deliveryOtpHash: hash, deliveryOtpTries: { gt: 0 } },
    data: { deliveryOtpTries: { decrement: 1 } },
  });
}

/**
 * Checked again inside the delivery's transaction (screen, driver app and chat alike; there is no other path): passes
 * when the delivery is already confirmed, or the code matches and has not expired. The try was already counted by
 * claimDeliveryTry, so nothing is counted here.
 */
export async function checkDeliveryCode(db: Db, tripId: string, code: string | null) {
  const t = await db.trip.findUniqueOrThrow({ where: { id: tripId }, select: codeTripSelect });
  if (t.deliveryCheckedAt) return;
  if (!readTry(t, code).right) throw wrongCode(DELIVERY_CODE_TRIES - t.deliveryOtpTries);
  await db.trip.update({
    where: { id: t.id },
    data: { ...CLEARED, deliveryCheckedAt: new Date(), deliveryCheckedBy: 'OTP' },
  });
}

type ViewTrip = CodeTrip & {
  deliveryCheckedBy: string | null;
  deliveryCheckNote: string | null;
  deliveryDevSms: string | null;
};

const statusOf = (t: ViewTrip) => ({
  sentAt: t.deliveryOtpSentAt,
  expiresAt: t.deliveryCheckedAt ? null : t.deliveryOtpExpiresAt,
  to: maskPhone(recipientPhone(t)),
  recipient: t.returnToConsignor ? ('CONSIGNOR' as const) : ('CONSIGNEE' as const),
  locked: !t.deliveryCheckedAt && t.deliveryOtpTries >= DELIVERY_CODE_TRIES,
  triesLeft: Math.max(0, DELIVERY_CODE_TRIES - t.deliveryOtpTries),
  confirmedAt: t.deliveryCheckedAt,
  confirmedBy: t.deliveryCheckedBy,
});

/** Shipper's view: status, plus the SMS text in development when no gateway is set. Never the code in production. */
export const deliveryCodeForShipper = (t: ViewTrip) =>
  t.deliveryOtpSentAt || t.deliveryCheckedAt
    ? { ...statusOf(t), note: t.deliveryCheckNote, devSms: env.isProduction ? null : t.deliveryDevSms }
    : null;

/** Carrier's view: status only. */
export const deliveryCodeForCarrier = (t: ViewTrip) =>
  t.deliveryOtpSentAt || t.deliveryCheckedAt ? statusOf(t) : null;
