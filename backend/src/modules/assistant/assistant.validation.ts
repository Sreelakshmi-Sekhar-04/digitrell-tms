import { Validator } from '../../validation/validator';
import { MAX_MESSAGE_LENGTH } from './assistant.constants';

/** POST /assistant/messages body. */
export function parseSendMessage(body: Record<string, unknown>) {
  const v = new Validator(body);
  const message = v.text('message', 'a message', { required: true, max: MAX_MESSAGE_LENGTH });
  const conversationId = v.text('conversationId', 'the conversation', { max: 60 });
  const rawSource = body.source;
  if (rawSource != null && rawSource !== 'voice' && rawSource !== 'text') v.fail('source', 'Source must be "voice" or "text".');
  v.done();
  return { message: message!, conversationId, source: rawSource === 'voice' ? ('voice' as const) : undefined };
}

/** POST /assistant/understand body: the message, the open conversation (or null), voice, and the shipment the browser has open. */
export function parseUnderstand(body: Record<string, unknown>) {
  const v = new Validator(body);
  const message = v.text('message', 'a message', { required: true, max: MAX_MESSAGE_LENGTH });
  const conversationId = v.text('conversationId', 'the conversation', { max: 60 });
  const focus = v.text('focus', 'the open shipment', { max: 40 });
  if (body.source != null && body.source !== 'voice' && body.source !== 'text') v.fail('source', 'Source must be "voice" or "text".');
  v.done();
  return { message: message!, conversationId, focus: focus ?? undefined, source: body.source === 'voice' ? ('voice' as const) : undefined };
}
