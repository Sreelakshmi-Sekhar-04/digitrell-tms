import { Validator } from '../../validation/validator';
import { MAX_MESSAGE_LENGTH } from './assistant.constants';

/** POST /assistant/messages body. */
export function parseSendMessage(body: Record<string, unknown>) {
  const v = new Validator(body);
  const message = v.text('message', 'a message', { required: true, max: MAX_MESSAGE_LENGTH });
  const conversationId = v.text('conversationId', 'the conversation', { max: 60 });
  const tripId = v.text('tripId', 'the shipment', { max: 60 });
  const rawSource = body.source;
  if (rawSource != null && rawSource !== 'voice' && rawSource !== 'text') v.fail('source', 'Source must be "voice" or "text".');
  v.done();
  return { message: message!, conversationId, tripId: tripId || null, source: rawSource === 'voice' ? ('voice' as const) : undefined };
}
