import {
  REDACT_MAX_CHARS,
  REDACT_MIN_NAME_LENGTH,
  REDACT_NAME_PLACEHOLDER,
  REDACT_PATTERNS,
} from './assistant.constants';

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The one step every free-text field passes before it is sent to the model. It replaces the given
 * people's names with "a team member" (longest first, any case), masks emails, phone numbers,
 * 12-digit numbers and PAN-shaped codes, and cuts the text to REDACT_MAX_CHARS.
 * Only the copy for the model changes; the screens keep their data.
 */
export function redact(text: string | null | undefined, names: readonly string[] = []): string | null {
  if (text == null) return null;
  const unique = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= REDACT_MIN_NAME_LENGTH))];
  unique.sort((a, b) => b.length - a.length);
  let out = unique.reduce((acc, n) => acc.replace(new RegExp(escapeRegExp(n), 'gi'), REDACT_NAME_PLACEHOLDER), text);
  for (const { re, mask } of REDACT_PATTERNS) out = out.replace(re, mask);
  return out.length > REDACT_MAX_CHARS ? `${out.slice(0, REDACT_MAX_CHARS)}…` : out;
}
