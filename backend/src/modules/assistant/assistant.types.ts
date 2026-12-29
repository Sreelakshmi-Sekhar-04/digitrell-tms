import type { Prisma } from '@prisma/client';
import type { AuthUser } from '../../types/auth.types';
import type { ToolSpec } from './llm/chat-model';
import type { FormView } from './assistant.forms';

export type ActionStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';

export interface SummaryLine {
  label: string;
  value: string;
}

/** What a confirmed action tells the chat: a sentence, and optionally the page to open. */
export interface ActionResult {
  message: string;
  href?: string;
  [extra: string]: unknown;
}

/** Carriers (or other choices) the user can untick on the card before confirming; the ids are checked again at confirm. */
export interface ActionSelect {
  key: 'carriers';
  label: string;
  min: 1;
  /** Exactly one may be chosen (a contract enquiry goes to one carrier). */
  single?: boolean;
  options: { id: string; name: string; detail: string; left?: string; note?: string; warn?: boolean; selected: boolean }[];
  /** What the carriers asked have in common: a free truck and driver that day. `truck` only when the user named it; `leftOut` counts usual carriers with none free. */
  free?: { truck: string | null; leftOut: number; leftOutNames?: string[]; fullNames?: string[] };
}

/** One-tap change of how the booking card sources carriers (Contract or Broadcast); the server re-prepares the card. */
export interface ActionSwitch {
  mode: 'BROADCAST' | 'CONTRACT';
  label: string;
}

/** The card the chat shows (SSE `action`, `done.action`, POST /messages, GET conversation). */
export interface ActionView {
  id: string;
  kind: string;
  title: string;
  lines: SummaryLine[];
  status: ActionStatus;
  expiresAt: string;
  confirmLabel: string;
  danger: boolean;
  result?: ActionResult;
  select?: ActionSelect;
  switch?: ActionSwitch;
}

/** A file the user attached to this message (see attachments.ts). Bytes and id stay server-side. */
export interface AttachmentRef {
  id: string;
  name: string;
  size: number;
  mimeType: string;
}

/** Who is asking: always taken from the signed-in request, never from model arguments. */
export interface ToolContext {
  companyId: string;
  user: AuthUser;
  /** Trips (loads) the tools resolved this turn (number to id), so the chat can link them. Ids never go to the model. */
  trips?: Map<string, string>;
  /** The conversation this turn belongs to (actions are stored against it). */
  conversationId?: string;
  /** The shipment whose chat the message or tap came from. */
  chatTrip?: { id: string; number: string };
  /** It came from the General chat: it is kept there, not moved to a shipment it names. */
  general?: boolean;
  /** Files attached to this message, in the order sent. */
  attachments?: AttachmentRef[];
  /** Set by a prepare_<kind> tool: the card to show the user. */
  prepared?: { action: ActionView | null };
  /** The user's messages of this conversation (recent history plus this one), to check a prefilled date was really said. */
  userText?: string;
  /** Only the user's latest message (this turn). */
  lastUserText?: string;
  /** Set by request_details when every required value is known: the values (form key to value) for the server to prepare directly. */
  autoPrepare?: Record<string, string | number>;
  /** The one-step booking form: what is missing is suggested, never asked, and refusals are worded for the user. */
  quick?: boolean;
  /** Set by the service when a prepare_ tool returned problems this turn: a form is then always shown, never skipped. */
  prepareRejected?: boolean;
  /** Set by request_details: the form to show the user (the turn then ends). */
  shown?: { form: FormView | null; /** A friendly sentence that goes with the form (the server wrote it, so the model need not). */ lead?: string };
}

export interface Tool {
  spec: ToolSpec;
  /** The phrase the chat shows while the tool runs; falls back to toolLabel(). */
  label?: string;
  run: (ctx: ToolContext, args: Record<string, unknown>) => Promise<unknown>;
}

/** Returned by prepare() when nothing can be prepared yet: the model reads it and asks the user. */
export interface ToolError {
  prepared: false;
  error?: string;
  problems?: Record<string, unknown>[];
  fields?: Record<string, string>;
  /** No carrier is free on the chosen day: the nearest days on which one is (YYYY-MM-DD, with a label), for tap choices. */
  freeDays?: { date: string; label: string }[];
}

export interface PreparedAction {
  /** Stored with the action and handed back to stale() and confirm(). Plain JSON, no ids of other companies. */
  payload: Record<string, unknown>;
  lines: SummaryLine[];
  /** What the user was shown that can drift (a rate, a count). stale() compares it with the situation at confirm time. */
  offerSnapshot?: string;
  /** Choices the user can untick before confirming (carriers); kept with the stored action. */
  select?: ActionSelect;
  /** The prepare arguments, kept so the card can be re-prepared (switch) without asking the model. */
  args?: Record<string, unknown>;
  switch?: ActionSwitch;
}

/** Audit fields every action writes after it commits (channel is always 'assistant'). */
export type ActionMeta = { actionId: string; conversationId: string };

export interface ConfirmOutcome {
  result: ActionResult;
  /** Runs after the commit: audits, notifications. A failure is logged and never reverts the action. */
  afterCommit?: (meta: ActionMeta) => Promise<void>;
}

/**
 * One kind of action the assistant can prepare and the user can confirm. A module exports one of these and
 * is listed in actions/shipper.index.ts or actions/carrier.index.ts; nothing else needs to change.
 */
export interface ActionDefinition {
  /** Stored in AssistantAction.kind, for example CREATE_BOOKING. Unique across shippers and carriers. */
  kind: string;
  title: string;
  confirmLabel: string;
  danger?: boolean;
  /** The prepare_<kind> tool the model calls. */
  tool: { name: string; description: string; parameters: Record<string, unknown>; label?: string };
  /** Validates with the same rules as the screen. Writes nothing. */
  prepare(ctx: ToolContext, args: Record<string, unknown>): Promise<PreparedAction | ToolError>;
  /** Runs inside the one transaction that claims the action. Throw HttpError to refuse (the claim rolls back). */
  confirm(tx: Prisma.TransactionClient, ctx: ToolContext, payload: Record<string, unknown>, selected?: string[]): Promise<ConfirmOutcome>;
  /** True when what the user saw no longer holds (the action is then cancelled with 409 ACTION_STALE). */
  stale?(
    ctx: ToolContext,
    payload: Record<string, unknown>,
    offerSnapshot?: string,
    /** The confirm transaction: read through it so the check and the action see the same rows. */
    db?: Prisma.TransactionClient,
  ): Promise<boolean>;
}
