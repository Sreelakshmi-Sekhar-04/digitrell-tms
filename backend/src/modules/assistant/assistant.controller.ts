import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { bodyOf, companyOf, userOf } from '../../utils/request.utils';
import * as assistantActions from './assistant.actions';
import * as assistantService from './assistant.service';
import * as assistantGuide from './assistant.guide';
import * as guidedActions from './assistant.guide-action';
import { MODEL_ERROR_MESSAGE } from './assistant.constants';
import { parseSendMessage } from './assistant.validation';
import { attachmentsOf, withAttachmentNote } from './attachments';

const contextOf = (req: Request) => ({ companyId: companyOf(req), user: userOf(req) });

/** Typed or tapped in the General chat of the "By shipment" view (the Timeline sends neither this nor a tripId). */
const fromGeneral = (req: Request) => (bodyOf(req) as { general?: unknown }).general === true;

/** The message, the files attached to it (checked to be the user's own) and the context the turn runs with. */
function turnOf(req: Request) {
  const { message, conversationId, source, tripId } = parseSendMessage(bodyOf(req));
  const attachments = attachmentsOf(req, bodyOf(req));
  return {
    ctx: { ...contextOf(req), attachments, general: fromGeneral(req) },
    input: { message: withAttachmentNote(message, attachments), conversationId, source, tripId },
  };
}

export const send = asyncHandler(async (req, res) => {
  const { ctx, input } = turnOf(req);
  res.json(await assistantService.sendMessage(ctx, input));
});

/**
 * Same turn as `send`, but as Server-Sent Events. Validation, limits and "not configured" errors are
 * thrown before any header is written, so they reach the error middleware as normal JSON.
 */
export const stream = asyncHandler(async (req, res) => {
  const { ctx, input } = turnOf(req);
  const turn = await assistantService.startTurn(ctx, input);

  // The request body is already read, so `req` close is not a disconnect; the response closing early is.
  let gone = false;
  const abort = new AbortController();
  res.on('close', () => {
    if (res.writableEnded) return;
    gone = true;
    abort.abort();
  });

  res.status(200).set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  const send = (event: string, data: unknown) => {
    if (!gone)
      res.write(`event: ${event}
data: ${JSON.stringify(data)}

`);
  };

  send('conversation', { conversationId: turn.conversationId });
  try {
    const result = await turn.run({
      tool: (name, label) => send('tool', { name, label }),
      action: (action) => send('action', action),
      delta: (text) => send('delta', { text }),
      status: (text) => send('status', { text }),
      closed: () => gone,
      signal: abort.signal,
    });
    send('done', { reply: result.reply, suggestions: result.suggestions, form: result.form, toolsUsed: result.toolsUsed, trips: result.trips, action: result.action, tripId: result.tripId ?? null, trip: result.trip });
  } catch (e) {
    console.error('assistant stream failed', e);
    send('error', { code: 'ASSISTANT_MODEL_ERROR', message: MODEL_ERROR_MESSAGE });
  }
  res.end();
});

export const conversations = asyncHandler(async (req, res) => {
  res.json(await assistantService.listConversations(contextOf(req)));
});

export const conversation = asyncHandler(async (req, res) => {
  res.json(await assistantService.getConversation(contextOf(req), req.params.id));
});

export const confirmAction = asyncHandler(async (req, res) => {
  res.json(await assistantActions.confirmAction(contextOf(req), req.params.id, (req.body as { selected?: unknown } | undefined)?.selected));
});

export const switchAction = asyncHandler(async (req, res) => {
  res.json(await assistantActions.switchAction(contextOf(req), req.params.id, (req.body as { mode?: unknown } | undefined)?.mode));
});

export const cancelAction = asyncHandler(async (req, res) => {
  res.json(await assistantActions.cancelAction(contextOf(req), req.params.id));
});

/** Guided booking: the grouped form with this company's options (GET) and its answers prepared as a card (POST). */
export const guidedBookingForm = asyncHandler(async (req, res) => {
  res.json(await assistantGuide.guidedBookingForm(contextOf(req)));
});

export const guidedBookingTemplates = asyncHandler(async (req, res) => {
  res.json(await assistantGuide.guidedBookingTemplates(contextOf(req), String(req.query.q ?? '')));
});

export const guidedRouteTemplates = asyncHandler(async (req, res) => {
  res.json(await assistantGuide.guidedRouteTemplates(contextOf(req), String(req.query.pickup ?? ''), String(req.query.drop ?? '')));
});

export const guidedBookingCarriers = asyncHandler(async (req, res) => {
  res.json(await assistantGuide.guidedBookingCarriers(contextOf(req), req.query));
});

export const guidedBookingContracts = asyncHandler(async (req, res) => {
  res.json(await assistantGuide.guidedBookingContracts(contextOf(req)));
});

export const guidedRouteAvailability = asyncHandler(async (req, res) => {
  res.json(await assistantGuide.guidedRouteAvailability(contextOf(req), req.query));
});

export const guidedBooking = asyncHandler(async (req, res) => {
  const body = bodyOf(req) as { conversationId?: unknown };
  const conversationId = typeof body?.conversationId === 'string' && body.conversationId ? body.conversationId : null;
  res.json(
    await assistantGuide.prepareGuidedBooking({ ...contextOf(req), general: fromGeneral(req) }, {
      conversationId,
      values: assistantGuide.parseGuidedValues(body),
      quick: (body as { quick?: unknown })?.quick === true,
      autoFilled: assistantGuide.parseAutoFilled(body),
    }),
  );
});

/** Guided action (click-first chat): a tapped option prepared as a card by the action itself; nothing changes yet. */
export const guidedAction = asyncHandler(async (req, res) => {
  const body = bodyOf(req);
  const ctx = { ...contextOf(req), general: fromGeneral(req) };
  const { def, args, said, conversationId, tripId } = guidedActions.parseGuidedAction(body, ctx.user.companyType);
  const attachments = attachmentsOf(req, body);
  res.json(await guidedActions.prepareGuidedAction(ctx, def, { conversationId, tripId, kind: def.kind, args, said, attachments }));
});
