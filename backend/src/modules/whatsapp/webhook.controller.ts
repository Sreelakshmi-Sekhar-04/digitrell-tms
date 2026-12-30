import { createHash, timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import { notFound } from '../../errors/http-error';
import { maskPhone } from '../../lib/wati';
import { applyStatus, claimEvent, eventKey, finishEvent } from './event-log.service';
import { normalisePhone } from './phone';
import { parseWatiEvent, type WatiMessageEvent } from './webhook.validation';

type RawRequest = Request & { rawBody?: Buffer };

/** Constant-time compare of equal-length buffers. A short configured token disables the webhook. */
export function tokenGuard(req: Request, _res: Response, next: NextFunction) {
  const want = env.wati.webhookToken;
  const got = String(req.params.token ?? '');
  if (want.length < 32) return next(notFound());
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return next(notFound());
  next();
}

/** Task 6 replaces this with the driver conversation. */
export async function handleInbound(_e: WatiMessageEvent, eventId: string): Promise<void> {
  await finishEvent(eventId, 'IGNORED', 'NOT_YET');
}

async function process(e: WatiMessageEvent, eventId: string) {
  try {
    if (e.eventType === 'message') return await handleInbound(e, eventId);
    const ref = e.whatsappMessageId ?? e.id;
    const local = (e as Record<string, unknown>).localMessageId ?? (e as Record<string, unknown>).local_message_id;
    await applyStatus(ref, e.eventType, typeof local === 'string' ? local : undefined);
    await finishEvent(eventId, 'PROCESSED', 'STATUS');
  } catch {
    // Never log the payload or the error text: either can hold message content.
    console.error('[wati webhook] processing failed');
    await finishEvent(eventId, 'FAILED', 'ERROR').catch(() => undefined);
  }
}

/** Always 200 for a valid token, so Wati does not retry bodies we cannot use. */
export async function receive(req: RawRequest, res: Response) {
  try {
    const e = parseWatiEvent(req.body);
    if (!e) {
      const raw = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? null));
      const key = `invalid:${createHash('sha256').update(raw).digest('hex')}`;
      await claimEvent(key, { eventType: 'invalid', status: 'IGNORED', outcome: 'INVALID', processedAt: new Date() });
      return void res.json({ ok: true });
    }
    const waId = normalisePhone(e.waId ?? '');
    const row = await claimEvent(eventKey(e), { eventType: e.eventType, phoneMasked: e.waId ? maskPhone(waId ?? e.waId) : null });
    res.json({ ok: true });
    if (row) setImmediate(() => void process(e, row.id));
  } catch {
    // A genuine persistence failure: fixed log line (no path, no payload), 500 so Wati retries.
    console.error('[wati webhook] could not record event');
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' } });
  }
}

/** A body that is not JSON or is too big, from a caller with a valid token: logged as invalid, still 200. */
export async function bodyError(err: unknown, req: RawRequest, res: Response, next: NextFunction) {
  const type = (err as { type?: string })?.type;
  try {
    let key: string;
    if (type === 'entity.too.large') key = `invalid:${createHash('sha256').update(`too-large:${req.headers['content-length'] ?? ''}`).digest('hex')}`;
    else if (err instanceof SyntaxError || type === 'entity.parse.failed') key = `invalid:${createHash('sha256').update(req.rawBody ?? Buffer.alloc(0)).digest('hex')}`;
    else return next(err);
    await claimEvent(key, { eventType: 'invalid', status: 'IGNORED', outcome: 'INVALID', processedAt: new Date() });
    res.json({ ok: true });
  } catch {
    console.error('[wati webhook] could not record event');
    res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' } });
  }
}
