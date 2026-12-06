import { Validator } from '../../validation/validator';
import { MAX_MESSAGE_LENGTH } from './assistant.constants';

/** POST /assistant/messages body. */
export function parseSendMessage(body: Record<string, unknown>) {
  const v = new Validator(body);
  const message = v.text('message', 'a message', { required: true, max: MAX_MESSAGE_LENGTH });
  const conversationId = v.text('conversationId', 'the conversation', { max: 60 });
  v.done();
  return { message: message!, conversationId };
}
