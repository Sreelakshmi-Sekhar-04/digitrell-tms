/**
 * Suggested replies: the model ends each final answer with one `<suggestions>["..",".."]</suggestions>` line.
 * It is stripped from the text (also while streaming), parsed and cleaned here. Anything unusable gives no
 * suggestions, never a broken reply.
 */
export const MAX_SUGGESTIONS = 4;
export const MAX_SUGGESTION_LENGTH = 40;

const OPEN = '<suggestions>';
/** The same list written without its tag, as the very last thing in the reply. */
const UNTAGGED = /\s*(\[\s*"(?:[^"\\\n]|\\.)*"(?:\s*,\s*"(?:[^"\\\n]|\\.)*")*\s*\])\s*$/;
const BLOCK = /<suggestions>([\s\S]*?)(?:<\/suggestions>|$)/i;

/** Added as a system message on every turn, for shippers and carriers alike. */
export const SUGGESTIONS_PROMPT = `End every final answer (not a tool-calling message) with one last line: <suggestions>["a","b","c"]</suggestions>
- 2 to 4 short strings, each at most ${MAX_SUGGESTION_LENGTH} characters, written as the USER's next message in the user's language.
- If you asked a question or need a choice, give the concrete answers from tool results or the user's words (real carriers, shipments, trucks, addresses, Yes/No); never invent options. Otherwise the most useful next steps.
- After a prepare_ action card, never suggest confirming, approving, cancelling, yes or no (the card's buttons do that); suggest changes such as "Change pickup date".
- Order them most useful first: the chat shows only the first two and puts the rest behind "More options".
- Use [] when nothing fits (for example after an error). Never mention this line.`;

/** Words that mean confirm, approve, cancel, yes or no, in English and common Indian languages (romanised and native). */
const CARD_WORDS = /\b(confirm|confirmed|approve|cancel|yes|no|ok|okay|proceed|haan|han|nahi|nahin|theek|sahi|aam|illa|sari|avunu|kadu|hoon|alla|ho|nako)\b|\u0939\u093e\u0901|\u0939\u093e\u0902|\u0928\u0939\u0940\u0902|\u0b86\u0bae\u0bcd|\u0b87\u0bb2\u0bcd\u0bb2\u0bc8|\u0d05\u0d24\u0d46|\u0d05\u0d32\u0d4d\u0d32|\u0c05\u0c35\u0c41\u0c28\u0c41|\u0c15\u0c3e\u0c26\u0c41|\u0cb9\u0ccc\u0ca6\u0cc1|\u0c87\u0cb2\u0ccd\u0cb2/i;

/** After an action card is shown its own buttons confirm or cancel it, so such suggestions are dropped. */
export const dropCardSuggestions = (list: string[]) => list.filter((s) => !CARD_WORDS.test(s));

/** Removes the suggestions block (even an unfinished one) and returns the visible text with the cleaned list. */
export function splitSuggestions(content: string): { text: string; suggestions: string[] } {
  const m = BLOCK.exec(content) ?? UNTAGGED.exec(content);
  if (!m) return { text: content, suggestions: [] };
  return { text: content.slice(0, m.index).trimEnd(), suggestions: parseSuggestions(m[1]) };
}

export function parseSuggestions(raw: string): string[] {
  try {
    return cleanSuggestions(JSON.parse(raw.trim()));
  } catch {
    return [];
  }
}

/** Trim, collapse spaces, drop empty, too long and repeated items, keep at most MAX_SUGGESTIONS. */
export function cleanSuggestions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of value) {
    if (typeof v !== 'string') continue;
    // eslint-disable-next-line no-control-regex
    const s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    const key = s.toLowerCase();
    if (!s || s.length > MAX_SUGGESTION_LENGTH || seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length === MAX_SUGGESTIONS) break;
  }
  return out;
}

/**
 * Sits in front of the streaming callback: passes text through but holds back anything that could be the
 * start of the suggestions block, and swallows the block itself.
 */
export class SuggestionStreamFilter {
  private held = '';
  private swallowing = false;

  constructor(private readonly out: (text: string) => void) {}

  push(chunk: string): void {
    if (this.swallowing) return;
    const text = this.held + chunk;
    const at = text.toLowerCase().indexOf(OPEN);
    if (at >= 0) {
      this.swallowing = true;
      this.held = '';
      if (at > 0) this.out(text.slice(0, at).trimEnd());
      return;
    }
    // Keep back the longest tail that is still a prefix of the marker.
    let keep = 0;
    for (let n = Math.min(OPEN.length - 1, text.length); n > 0; n--) {
      if (OPEN.startsWith(text.slice(-n).toLowerCase())) {
        keep = n;
        break;
      }
    }
    this.held = text.slice(text.length - keep);
    if (text.length > keep) this.out(text.slice(0, text.length - keep));
  }

  /** Call when the model call ends: a held tail that never became the marker is real text. */
  flush(): void {
    if (!this.swallowing && this.held) this.out(this.held);
    this.held = '';
  }
}
