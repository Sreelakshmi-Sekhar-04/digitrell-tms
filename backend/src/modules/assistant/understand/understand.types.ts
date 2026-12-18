/**
 * Natural-language understanding shared by the shipper and carrier assistants (one layer, two role handlers).
 *
 *   message ─► model (JSON only, no tools) ─► validate ─┐
 *                └─ timeout / bad JSON ─► rules ────────┴─► merge with conversation context ─► role handler.decide()
 *                                                            (resolve own records, retrieve, prepare a card, clarify)
 *
 * The model only ever proposes an intent and plain entities (words, numbers, dates). It never sees or returns ids.
 * Every entity is checked again by the role handler against the signed-in company's own records before use, and a
 * consequential intent can at most PREPARE an existing action card (ActionDefinition.prepare); the user confirms it.
 */
import type { ActionView, ToolContext } from '../assistant.types';

export type Role = 'SHIPPER' | 'CARRIER';

/** Intents both roles share. Role intents are declared by each handler's catalogue (IntentSpec.name). */
export const SHARED_INTENTS = [
  'greeting',
  'help',
  /** "What is Contract Booking?", "what does in transit mean?": answered directly (knowledge, else the AI). */
  'general_question',
  /** "Yes", "go ahead": continues the pending workflow. A pending card is confirmed by the frontend's button path. */
  'confirm',
  /** "No", "not now": drops the pending workflow. */
  'deny',
  /** "Tomorrow instead", "use KL08AB1234", "no, SH-1043": changes slots of the pending workflow or the focus. */
  'correction',
  /** "Show me more": the next page of the last list. */
  'show_more',
  /** Something this app cannot do for this role (quote a price, edit the fleet, ...). */
  'unsupported',
  /** Not understood: goes to the full AI chat (tool loop), never a dead end. */
  'unknown',
] as const;
export type SharedIntent = (typeof SHARED_INTENTS)[number];

/** Plain values the model (or the rules) may extract. No ids, ever. */
export interface Entities {
  /** A shipment number as said, normalised to SH-0142 form. Checked to be the company's own before use. */
  shipmentNumber?: string;
  /** "this shipment", "that one", "the previous one", "the first one", "the last one". */
  reference?: 'this' | 'previous' | 'first' | 'second' | 'third' | 'last';
  /** Places as said (shipper: pickup/drop; carrier: origin/destination filters use the same keys). */
  pickup?: string;
  drop?: string;
  /** YYYY-MM-DD, India time (relative words already converted). */
  date?: string;
  /** HH:mm, 24 h. */
  time?: string;
  weight?: number;
  weightUnit?: 'tonnes' | 'kg' | 'pounds';
  material?: string;
  packages?: number;
  packageUnit?: string;
  truckType?: string;
  sourcingMode?: 'contract' | 'broadcast';
  /** Indian registration, normalised: KL08AB1234. */
  truckNumber?: string;
  driverName?: string;
  /** A trip step or list filter: reached_pickup, loaded, location, reached_drop, delivered, in_transit, delayed, waiting, at_risk, ... */
  status?: string;
  /** BREAKDOWN | ACCIDENT | DELAY | OTHER (the app's exception kinds). */
  problemKind?: string;
  /** What a change or correction is about: pickup, drop, date, time, truckType, weight, material, truck, driver, shipment. */
  field?: string;
  /** The new value for `field`, as said. */
  value?: string;
  /** general_question: a knowledge topic key of the role (contract_booking, broadcast_booking, status_meaning, pod, ...). */
  topic?: string;
  lrNumber?: string;
  /** Free words the user said about a problem, a reason or a search. */
  note?: string;
}
export type EntityKey = keyof Entities;

/** One intent of a role's catalogue: what the prompt describes and what validation accepts. */
export interface IntentSpec {
  name: string;
  description: string;
  /** Two or three example sentences (go into the model prompt). */
  examples: string[];
  /** Entities this intent may carry; others are dropped by validation. */
  slots: EntityKey[];
  /** Entities without which the action cannot be prepared (a target shipment is resolved separately). */
  required: EntityKey[];
  /** Changes something (accept, assign, status, cancel, book...): may only prepare a card, never execute. */
  consequential: boolean;
  /** Needs a target shipment (from the message, a reference or the conversation focus). */
  needsShipment?: boolean;
}

/** What the layer understood, after validation (sent to the browser; no ids). */
export interface Understanding {
  role: Role;
  intent: string;
  entities: Entities;
  /** Required entities still missing (the target shipment counts as 'shipmentNumber'). */
  missing: EntityKey[];
  /** True when several records or meanings fit; the reply then asks one short question. */
  ambiguous: boolean;
  /** 0..1 as reported by the model (rules: 0.6 for a clear match, 0.3 otherwise). */
  confidence: number;
  /** True when the next step is a card the user must confirm. */
  needsConfirmation: boolean;
  /** Who produced it: the model, or the rules after a model failure, timeout or invalid output. */
  source: 'model' | 'rules';
}

/**
 * What the turn does next:
 * - answer: a direct reply (greeting, help, general question, unsupported with a suggestion)
 * - clarify: one short question, with at most two options (the frontend adds More options)
 * - retrieve: real records were fetched (records), or an existing list flow runs (run)
 * - workflow: an existing guided flow continues (run), e.g. the booking steps or the assign step
 * - confirm: a card was prepared (action); nothing happens until the user presses its button
 * - chat: hand the message to the full AI chat (tool loop) as before
 */
export type NextStep = 'answer' | 'clarify' | 'retrieve' | 'workflow' | 'confirm' | 'chat';

/**
 * An existing frontend guided flow to run. Mirrors a subset of the frontend `GuideIntent`
 * (frontend/src/types/assistant.types.ts) with the SAME shape, so the browser runs it as if tapped.
 * Ids here come from the server's own lookups of the signed-in company's records, never from the model.
 */
export type FlowRun =
  | { kind: 'menu' }
  | { kind: 'book'; text?: string; start?: 'repeat' | 'new'; prefill?: Record<string, string | number> }
  | { kind: 'track' }
  | { kind: 'search'; q: string }
  | { kind: 'shipment'; id: string }
  | { kind: 'shipments' }
  | { kind: 'shipmentList'; label: string; tab?: string; view?: string; from?: 'shipments' | 'exceptions' | 'bookings' }
  | { kind: 'exceptions' }
  | { kind: 'bookings' }
  | { kind: 'carriers' }
  | { kind: 'carrierList'; q?: string }
  | { kind: 'cShipments' }
  | { kind: 'cLoads'; view: string; label: string; filter?: { field: 'origin' | 'destination' | 'truckType'; value: string } }
  | { kind: 'cSearch'; q: string }
  | { kind: 'cLoad'; id: string }
  | { kind: 'cAssign'; id: string; truck?: string }
  | { kind: 'cForm'; id: string; form: 'decline' | 'loaded' | 'location' | 'delivered' | 'problem' | 'pod' | 'invoice' | 'dispute'; claim?: string }
  | { kind: 'cFleet'; what?: 'trucks' | 'drivers' }
  | { kind: 'cBilling' }
  | { kind: 'cApprovals' }
  | { kind: 'cPerformance' };

/** A real record the turn retrieved (own company only). The browser opens it with { kind: 'shipment' | 'cLoad', id }. */
export interface UnderstandRecord {
  id: string;
  number: string;
  title: string;
  subtitle?: string;
  meta?: string;
  /** Status label as the app shows it. */
  badge?: string;
}

/** A suggested next step under the reply: at most two are sent; the browser adds More options (the menu). */
export interface UnderstandOption {
  label: string;
  /** Text to send as the user's next message (goes through this same pipeline). */
  say?: string;
  /** Or an existing guided flow to run. */
  run?: FlowRun;
}

/** POST /api/assistant/understand response. */
export interface UnderstandResponse {
  conversationId: string;
  understanding: Understanding;
  next: NextStep;
  /** Always set (short, conversational). For 'chat' it is empty and the browser sends the message to the AI chat. */
  reply: string;
  options: UnderstandOption[];
  records?: UnderstandRecord[];
  run?: FlowRun;
  /** A prepared card (status PENDING): the same ActionView the chat already renders with Confirm and Cancel. */
  action?: ActionView;
  /** A page to open for more. */
  href?: string;
}

/** Kept per conversation (AssistantConversation.context), never shared across users or companies. */
export interface ConversationContext {
  /** The shipment the user is talking about (last one named, opened or acted on). */
  focus?: { number: string };
  /** Numbers of the last list shown, in order ("the first one", "show me more"). */
  lastList?: { intent: string; numbers: string[]; offset: number; entities: Entities };
  /** A workflow waiting for details: the next message's entities are merged into it. */
  pending?: { intent: string; entities: Entities; missing: EntityKey[] };
  lastIntent?: string;
}

/** One turn as a role handler sees it. */
export interface TurnInput {
  ctx: ToolContext;
  conversationId: string;
  message: string;
  context: ConversationContext;
}

/** What a role handler decides. `context` replaces the stored context when given. */
export interface Decision {
  next: NextStep;
  reply: string;
  options?: UnderstandOption[];
  records?: UnderstandRecord[];
  run?: FlowRun;
  action?: ActionView;
  href?: string;
  context?: ConversationContext;
  /** Set by the handler when it found the request ambiguous or prepared a card. */
  ambiguous?: boolean;
  needsConfirmation?: boolean;
}

/** One role's side of the layer. The shared core owns the model call, validation, rules for shared intents and context. */
export interface RoleHandler {
  role: Role;
  /** The role's own intents (shared intents are added by the core). */
  intents: IntentSpec[];
  /** One paragraph on what this role can do in the app (prompt, help and unsupported replies). */
  capabilities: string;
  /** Things this role cannot do here, each with where to do it instead (prompt and unsupported replies). */
  limits: string[];
  /** Knowledge answers by topic key, from the app's real rules (general_question). */
  knowledge: Record<string, { question: string; answer: string }>;
  /**
   * Rules fallback for this role's intents: given the text and the entities the shared rules already extracted,
   * the intent name (or null when no role intent fits). Used when the model fails, times out or returns bad JSON.
   */
  classify(text: string, entities: Entities, context: ConversationContext): string | null;
  /** Resolve entities against the company's own records, retrieve, prepare a card or clarify. Never executes. */
  decide(turn: TurnInput, u: Understanding): Promise<Decision>;
}

/** Helper type for handlers that return the response pieces. */
export type HandlerResult = Pick<UnderstandResponse, 'next' | 'reply' | 'options' | 'records' | 'run' | 'action' | 'href'>;
