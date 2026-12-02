import { Validator } from '../../validation/validator';
import { LANGUAGES } from '../../constants/master.constants';
import { DEFAULT_PREFS, MESSAGE_TYPES, QUIET } from './profile.constants';

export interface MessagePrefsInput {
  language: (typeof LANGUAGES)[number];
  quiet: string;
  prefs: Record<string, boolean>;
}

/** "My messages" form: language, quiet hours and which updates to get. */
export function parseMessagePrefs(body: Record<string, unknown>): MessagePrefsInput {
  const v = new Validator(body);
  const language = v.oneOf('language', 'a language', LANGUAGES);
  const quiet = String(body?.quietHours ?? '');
  if (!QUIET.includes(quiet)) v.fail('quietHours', 'Choose quiet hours from the list.');
  const raw = (body?.prefs ?? {}) as Record<string, unknown>;
  const prefs: Record<string, boolean> = { ...DEFAULT_PREFS };
  for (const k of MESSAGE_TYPES) if (k in raw) prefs[k] = raw[k] === true;
  v.done();
  return { language: language!, quiet, prefs };
}
