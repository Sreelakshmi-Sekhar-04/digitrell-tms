/**
 * Words people type to the chat that are not answers: greetings, stop, back, skip, "I don't know", no, help, and a
 * menu action said in other words. Pure text rules, no React. Order of meaning is decided by the caller (section 4
 * of the conversation design).
 */
import type { GuideOption } from '@/types/assistant.types';

const clean = (t: string) =>
  t
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const GREETING_RE = /^(hi+|hii+|hello+|helo+|hey+|hiya|hola|namaste|namaskar|good (morning|afternoon|evening)|gm|greetings)( there| assistant| team| everyone)?( how are you( doing)?| how r u)?$/;
export const isGreeting = (t: string) => GREETING_RE.test(clean(t));

/** "Good morning" back to a good morning; "Hello" to a hello; otherwise "Hi". */
export function greetBack(t: string): string {
  const c = clean(t);
  const part = /good (morning|afternoon|evening)/.exec(c);
  if (part) return `Good ${part[1]}`;
  if (c.startsWith('hello')) return 'Hello';
  if (c.startsWith('namaste') || c.startsWith('namaskar')) return 'Namaste';
  if (c.startsWith('hey')) return 'Hey';
  return 'Hi';
}

/** The greeting for the time of day, in India (the app's clock). */
export function timeGreeting(now: Date = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }).format(now)) % 24;
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export const isStop = (t: string) => /^(stop|cancel|cancel (the )?(booking|this)|quit|exit|never ?mind|forget it|leave it|abort)$/.test(clean(t));
export const isBack = (t: string) => /^(back|go back|previous|previous question|undo)$/.test(clean(t));
export const isSkip = (t: string) => /^(skip|skip it|skip this|skip for now|skip this one|later|pass|ignore)$/.test(clean(t));
const UNSURE = [
  "(i )?(do not|dont|don't) know( (this|that|it|the answer))?",
  "(i )?(do not|dont|don't) know (the|my|its|it's) \\w+( \\w+)?",
  "(i am|i'm|im) not sure( about (this|that|it))?",
  'not sure( about (this|that|it))?',
  'unsure',
  '(i )?have no (idea|clue)',
  'no (idea|clue)',
  'idk',
  'dunno',
  "(i )?(can't|cant|cannot) find (it|that|this|my \\w+( \\w+)?)",
  "(i )?(can't|cant) (decide|choose)",
  'you (decide|choose|pick)( for me)?',
  'anything( is fine| works| will do)?',
  'any( one| of them)?',
  'whatever( you (like|think|prefer))?',
  'help( me)?',
  '(i )?need help',
  'can you help( me)?',
  'what should i (do|choose|pick)',
  'maybe',
];
const UNSURE_RE = new RegExp('^(' + UNSURE.join('|') + ')$');
export const isUnsure = (t: string) => UNSURE_RE.test(clean(t));
export const isDone = (t: string) => /^(that'?s all|that is all|thats all|that'?s it|done|all done|finished|i'?m done|im done|nothing else|nothing more|no more|all good|that will do)$/.test(clean(t));
export const isNo = (t: string) => /^(no|nope|nah|none|nothing|no thanks|no thank you|not now|n)$/.test(clean(t));
export const isYes = (t: string) => /^(yes|yeah|yep|yup|ok|okay|sure|go ahead|continue|proceed|y|please do|alright)$/.test(clean(t));
export const isHelp = (t: string) => /^(help|help me|i need help|need help|can you help( me)?|what can you do|what can i do|options|menu)$/.test(clean(t));

/** The question a word names, specific before general ("pickup date" before "pickup"). */
const TARGETS: [string, string][] = [
  ['pickupDate', '(?:(?:pick ?up|loading) )?(?:date|day)'],
  ['reportingAt', '(?:(?:reporting|report|pick ?up|loading) )?(?:time|reporting)'],
  ['packageQty', 'packages?|quantity|qty|cartons?|boxes|packing'],
  ['weight', 'weight'],
  ['truckType', '(?:truck|vehicle)(?: type)?'],
  ['material', 'material|goods|cargo|product'],
  ['sourcingMode', 'method|contract|broadcast|way|arrangement'],
  ['contracts', 'carriers?'],
  ['pickup', 'pick ?up(?: place| point| address| location)?|origin|loading(?: place| point| address| location)?'],
  ['drop', 'drop ?(?:off)?(?: place| point| address| location)?|destination|delivery(?: place| point| address| location)?'],
  ['budget', 'budget'],
];
export interface Target {
  key: string;
  /** What the user wants it to be, when they said ("change pickup to Pune"). */
  value?: string;
}
const raw = (t: string) => t.trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
const keyOf = (head: string): string | null => {
  for (const [key, frag] of TARGETS) if (new RegExp('\\b(?:' + frag + ')\\b', 'i').test(head)) return key;
  return null;
};
/** "change the pickup", "edit drop", "change pickup to Pune", "change the date to tomorrow". */
export function changeTarget(t: string): Target | null {
  const m = /^(?:please |i want to |i'd like to |i would like to |can i |could i |let me |i need to )?(?:change|edit|update|fix|correct|modify|redo)(?: the| my)? (.+)$/i.exec(raw(t).replace(/[’]/g, "'"));
  if (!m) return null;
  const sp = /^(.*?)\s+(?:to|as|=)\s+(.+)$/i.exec(m[1]!);
  const head = sp ? sp[1]! : m[1]!;
  const key = keyOf(head);
  if (!key) return null;
  return sp ? { key, value: sp[2]!.trim() } : { key };
}
/** A field named on its own ("pickup", "the budget", "budget 50000"): what to ask, or set. */
export function bareTarget(t: string): Target | null {
  const s = raw(t).replace(/^(?:the|my) /i, '');
  for (const [key, frag] of TARGETS) {
    const m = new RegExp('^(?:' + frag + ')(?:\\s+(?:is|to|as|at|=))?(?:\\s+(.+))?$', 'i').exec(s);
    if (m) return m[1] ? { key, value: m[1].trim() } : { key };
  }
  return null;
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'my', 'me', 'please', 'i', 'want', 'to', 'need', 'would', 'like', 'can', 'you', 'could', 'show',
  'open', 'go', 'let', 'lets', "let's", 'us', 'for', 'now', 'do', 'wanna', 'see', 'view', 'get', 'start', 'find', 'some', 'of',
]);
const stem = (w: string) => w.replace(/(ings|ing|es|s)$/, (m) => (m === 'es' ? 'e' : '')).replace(/e$/, '');
const sig = (t: string) =>
  clean(t)
    .split(' ')
    .filter((w) => w && !STOP_WORDS.has(w))
    .map(stem);

/** Words people use for a menu action, by the label's own words. Extra only; the label itself always matches. */
const ALIASES: [RegExp, string[]][] = [
  [/^book a shipment$/, ['book', 'book shipment', 'book a truck', 'book truck', 'new shipment', 'create shipment', 'new booking', 'book a load', 'create a shipment', 'create new shipment', 'new shipment please', 'i want to book', 'make a booking', 'book a new shipment']],
  [/^track a shipment$/, ['track', 'track shipment', 'tracking', 'where is my shipment', 'track my shipment', 'track a load', 'shipment status', 'where is my load']],
  [/^view shipments$/, ['shipments', 'my shipments', 'all shipments', 'view shipment', 'show shipments', 'list shipments', 'shipment list']],
  [/^find a carrier$/, ['find carrier', 'carriers', 'carrier', 'find carriers', 'search carrier']],
  [/^manage bookings$/, ['manage booking', 'bookings', 'my bookings']],
  [/^view exceptions$/, ['exceptions', 'delays', 'problems', 'delayed shipments']],
  [/^available shipments$/, ['available shipments', 'available loads', 'quote requests', 'quotes', 'offers', 'new requests', 'available']],
  [/^manage trips$/, ['manage trips', 'trips', 'my trips', 'update status', 'update trip']],
  [/^assign truck( and driver)?$/, ['assign', 'assign truck', 'assign a truck', 'assign driver', 'assign truck and driver']],
  [/^issue lr$/, ['issue lr', 'generate lr', 'create lr', 'lr', 'issue an lr', 'make lr']],
  [/^submit pod$/, ['pod', 'upload pod', 'submit a pod', 'proof of delivery']],
  [/^problems and exceptions$/, ['problems', 'exceptions', 'report a problem']],
  [/^billing and payments$/, ['billing', 'payments', 'invoices', 'invoice']],
  [/^approvals$/, ['approval', 'approvals']],
  [/^fleet availability$/, ['fleet', 'trucks', 'drivers', 'my fleet']],
  [/^performance$/, ['performance', 'my performance', 'scores']],
  [/^ask something else$/, ['other', 'something else', 'ask something', 'ask a question']],
];

/**
 * Edit distance with swapped neighbours counted as one change ("shipemt" is two from "shipment"). Stops early past
 * `max`, so long words cost little.
 */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = max + 1;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
  }
  return d[a.length]![b.length]!;
}

/** Words the chat knows: a typed word one or two letters off one of these is read as it. */
const KNOWN_WORDS = [
  'shipment', 'shipments', 'booking', 'bookings', 'book', 'track', 'tracking', 'carrier', 'carriers', 'previous', 'repeat',
  'contract', 'broadcast', 'truck', 'trucks', 'exceptions', 'delays', 'available', 'payments', 'invoices', 'approvals',
  'assign', 'driver', 'drivers', 'performance', 'create', 'manage', 'pickup', 'delivery', 'history', 'again', 'last',
];
/** How far a word may be from a known one: short words must be exact, longer ones may have one or two slips. */
const slack = (w: string) => (w.length >= 7 ? 2 : w.length >= 4 ? 1 : 0);
/** The words of the text with small typos put right ("new shipemt" reads "new shipment"). */
export function fixTypos(text: string, extra: string[] = []): string {
  const vocab = [...new Set([...KNOWN_WORDS, ...extra])];
  return clean(text)
    .split(' ')
    .map((w) => {
      if (!w || vocab.includes(w) || STOP_WORDS.has(w) || slack(w) === 0) return w;
      let best: [string, number] | null = null;
      for (const v of vocab) {
        const n = editDistance(w, v, slack(w));
        if (n <= slack(w) && (!best || n < best[1])) best = [v, n];
      }
      return best ? best[0] : w;
    })
    .join(' ');
}

/** "Repeat my last shipment", "book the same again", "rebook": a repeat booking. */
export function wantsRepeat(text: string): boolean {
  const c = fixTypos(text);
  return (
    /\b(repeat|rebook|reorder|duplicate)\b.*\b(shipment|booking|load|order|trip|last|previous)\b/.test(c) ||
    /^(repeat|rebook)( it| again| last| previous)?$/.test(c) ||
    /\b(book|ship|send)\b.*\b(same|again)\b/.test(c)
  );
}

/** "Show my previous shipments", "past bookings", "shipment history": the shipments list. */
export function wantsPastShipments(text: string): boolean {
  const c = fixTypos(text);
  if (c.split(' ').length > 8) return false;
  return /\b(previous|past|old|older|earlier|recent|completed|delivered)\b.*\b(shipments?|bookings?|trips?|loads?)\b/.test(c) || /\b(shipments?|bookings?|trip) history\b/.test(c);
}

/** The way to find a carrier said with a booking request ("book a contract shipment"). */
export function modeWord(text: string): 'Contract' | 'Broadcast' | null {
  const c = fixTypos(text);
  return /\bcontract\b/.test(c) ? 'Contract' : /\bbroadcast\b/.test(c) ? 'Broadcast' : null;
}

/** Menu labels a question is about, best first ("which carriers run Pune to Delhi?" is about finding a carrier). */
const TOPICS: [RegExp, RegExp][] = [
  [/\b(carriers?|transporters?|vendors?)\b/, /carrier/],
  [/\b(track|tracking|where|status|eta|reached|arrive|arriving|location)\b/, /^track/],
  [/\b(delay|delayed|delays|late|exceptions?|problems?|issues?|stuck)\b/, /exception|problem/],
  [/\b(book|booking|contract|broadcast|truck|trucks|vehicle|pickup|reporting|ship|shipment|send|load)\b/, /^book|available|assign/],
  [/\b(invoices?|bills?|billing|payments?|paid|due)\b/, /billing|payment/],
  [/\b(trips?|drivers?|fleet)\b/, /trip|fleet|assign/],
];
export function topicsOf(text: string, menu: GuideOption[]): GuideOption[] {
  const c = fixTypos(text);
  const out: GuideOption[] = [];
  for (const [words, label] of TOPICS) {
    if (!words.test(c)) continue;
    for (const o of menu) if (label.test(clean(o.label)) && !out.includes(o)) out.push(o);
  }
  return out;
}

/** A menu action said in other words ("book shipment", "track", "available shipments"). Null when not clearly one. */
export function matchMenu(text: string, menu: GuideOption[]): GuideOption | null {
  const exact = matchMenuExact(text, menu);
  if (exact) return exact;
  // Small typos: "new shipemt", "trak shipment", "availble shipments".
  const words = menu.flatMap((o) => [o.label, ...(ALIASES.find(([re]) => re.test(clean(o.label)))?.[1] ?? [])]).flatMap((l) => clean(l).split(' '));
  const fixed = fixTypos(text, words);
  return fixed !== clean(text) ? matchMenuExact(fixed, menu) : null;
}

function matchMenuExact(text: string, menu: GuideOption[]): GuideOption | null {
  const typed = clean(text);
  if (!typed || typed.split(' ').length > 6) return null;
  const typedSig = sig(typed).join(' ');
  if (!typedSig) return null;
  const labelOf = (o: GuideOption) => clean(o.label);
  for (const o of menu) {
    const l = labelOf(o);
    const aliases = ALIASES.find(([re]) => re.test(l))?.[1] ?? [];
    if (typed === l || typedSig === sig(l).join(' ') || aliases.some((a) => a === typed)) return o;
  }
  const ws = typedSig.split(' ');
  const hits = menu.filter((o) => {
    const words = sig(o.label);
    return ws.every((w) => words.includes(w));
  });
  return hits.length === 1 ? hits[0]! : null;
}

/** True when the text reads like a question or request for the AI rather than an answer. */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  if (t.includes('?')) return true;
  const c = clean(t);
  if (/^(what|why|how|when|where|who|which|can|could|do|does|is|are|will|would|should|tell|show|explain|give|list|find|any)\b/.test(c) && c.split(' ').length > 2) return true;
  return c.split(' ').length >= 7;
}

/**
 * A question about something rather than an answer: "what does broadcast mean?", "why is contract cheaper",
 * "explain broadcast". It may name a choice, but it is not choosing it.
 */
export function asksAbout(text: string): boolean {
  const c = clean(text);
  return (
    /^(what|whats|what's|why|explain|tell me (about|more)|how (does|do|is|are|much|long|many))\b/.test(c) ||
    /\b(difference between|what does .+ mean|meaning of)\b/.test(c)
  );
}

export const SHIPMENT_NUMBER_RE = /^SH-?\d+$/i;

/** The document a word names. Order matters: "e-way bill" before "bill". */
const DOC_WORDS: [RegExp, 'LR' | 'POD' | 'INVOICE' | 'EWAY' | 'PHOTO' | null][] = [
  [/\b(e ?way ?bill|eway ?bill|ewb)\b/, 'EWAY'],
  [/\b(lr|lorry receipt|consignment note)\b/, 'LR'],
  [/\b(pod|proof of delivery)\b/, 'POD'],
  [/\b(delivery photos?|photos?)\b/, 'PHOTO'],
  [/\b(invoice|invoices|bill)\b/, 'INVOICE'],
  [/\b(documents?|docs?|papers)\b/, null],
];
const DOC_VERB = /^(?:(?:please|pls|can you|could you|i want to|i would like to|i'd like to|let me|i need to|i need|i want|lets|let's) )*(?:show|view|open|download|get|see|print|fetch|give|find|need|want)\b/;

/**
 * A request for a shipment's document in other words: "show LR for SH-24408", "download POD", "invoice for SH-24408",
 * "open documents". The document kind (none = all of them) and the shipment number when one is said. Needs a verb
 * (so "issue LR" and "send invoice", which are actions, are not taken) or a shipment number after "for/of".
 */
export function docRequest(text: string): { only: 'LR' | 'POD' | 'INVOICE' | 'EWAY' | 'PHOTO' | null; q?: string } | null {
  const c = clean(text);
  if (!c || c.split(' ').length > 10) return null;
  const hit = DOC_WORDS.find(([re]) => re.test(c));
  if (!hit) return null;
  const num = /\bsh-?(\d+)\b/i.exec(text);
  const named = /\b(?:for|of|on)\b/.test(c) && !!num;
  if (!DOC_VERB.test(c) && !named) return null;
  return { only: hit[1], ...(num ? { q: `SH-${num[1]}` } : {}) };
}
