/** Shapes of /api/assistant (see backend assistant.mapper.ts and assistant.service.ts). */
import type { Tone } from '@/components/ui/Chip';
export interface AssistantConversation {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ActionStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';

export interface ActionSelectOption {
  id: string;
  name: string;
  detail: string;
  note?: string;
  warn?: boolean;
  selected: boolean;
}

export interface ActionSelect {
  key: 'carriers';
  label: string;
  min: 1;
  options: ActionSelectOption[];
}

export interface AssistantAction {
  id: string;
  kind: string;
  title: string;
  lines: { label: string; value: string }[];
  status: ActionStatus;
  expiresAt: string;
  confirmLabel?: string;
  danger?: boolean;
  /** Offers the other sourcing mode as a new card. */
  switch?: { mode: 'BROADCAST' | 'CONTRACT'; label: string };
  /** Client only: replaced by a newer card after a switch. */
  superseded?: boolean;
  /** Optional checklist; confirm then sends the ticked ids. */
  select?: ActionSelect;
  /** Booking cards also keep the new trip. */
  tripId?: string;
  tripNumber?: string;
  result?: { message?: string; href?: string; tripId?: string; tripNumber?: string } | null;
}

export interface AttachmentRef {
  id: string;
  name: string;
  size: number;
  mimeType: string;
}

/** A file in the composer: uploading, ready or failed. */
export interface PendingAttachment {
  key: string;
  name: string;
  size: number;
  mimeType: string;
  status: 'uploading' | 'ready' | 'error';
  progress: number;
  id?: string;
  error?: string;
}

export type FormFieldKind = 'choice' | 'multi' | 'date' | 'datetime' | 'number' | 'text';

export interface AssistantFormField {
  key: string;
  label: string;
  kind: FormFieldKind;
  options?: string[];
  required?: boolean;
  /** For 'multi': an array of option labels, or a ", "-joined string, to pre-tick. */
  value?: string | number | string[];
  unit?: string;
  /** A server default (not chosen by the user): shown selected, but not listed as "Already have" until touched. */
  isDefault?: boolean;
}

/** A past booking on this route that fills several fields in one tap (max 3). */
export interface AssistantFormPreset {
  id: string;
  label: string;
  detail: string;
  /** Keyed by the form's field keys; a choice value is one of that field's option labels. */
  values: Record<string, string | number>;
}

/** Inputs the assistant needs, answered by tapping instead of typing. */
export interface AssistantForm {
  id: string;
  title: string;
  fields: AssistantFormField[];
<<<<<<< HEAD
<<<<<<< HEAD
  presets?: AssistantFormPreset[];
  /** Presets per route, used when pickup/drop are answered inside the form (strings are the option labels). */
  presetsByRoute?: { pickup: string; drop: string; presets: AssistantFormPreset[] }[];
=======
=======
  presets?: AssistantFormPreset[];
  /** Presets per route, used when pickup/drop are answered inside the form (strings are the option labels). */
  presetsByRoute?: { pickup: string; drop: string; presets: AssistantFormPreset[] }[];
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  /**
   * Set on the chat's own forms: their answers are prepared directly (not sent to the AI as text). 'booking' is
   * the shipper's Book a shipment form; 'action' is a carrier action (see guideAction).
   */
  guided?: 'booking' | 'action';
  /** For guided 'action' forms: the carrier action to prepare and the arguments already chosen by clicks. */
  guideAction?: GuideAction;
}

/** A carrier action a click prepares as a card (POST /assistant/guide/action). Kinds are the server's action kinds. */
export interface GuideAction {
  kind: string;
  args: Record<string, string | number | boolean>;
  /** Form answers that are option labels to send as codes, e.g. { kind: { Breakdown: 'BREAKDOWN' } }. */
  codes?: Record<string, Record<string, string>>;
  /** Attach the files waiting in the composer (the signed POD photo). */
  withFiles?: boolean;
}

/** Carrier lists in the guided chat: a Shipments tab, or the shipments at one stage (by the load's panel). */
export type CarrierLoadView =
  | 'all'
  | 'action'
  | 'transit'
  | 'delivered'
  | 'closed'
  | 'offers'
  | 'assign'
  | 'status'
  | 'report'
  | 'hold'
  | 'pod'
  | 'unbilled'
  | 'invoiced';

/** Small forms the carrier chat asks before preparing an action (each maps to one server action). */
export type CarrierFormKind = 'decline' | 'loaded' | 'location' | 'delivered' | 'problem' | 'pod' | 'invoice' | 'dispute';

/** What a click in the guided (click-first) chat asks for. Each one maps to an existing page or API. */
export type GuideIntent =
  | { kind: 'menu' }
  | { kind: 'book'; prefill?: Record<string, string | number>; label?: string }
  | { kind: 'track' }
  | { kind: 'search'; q: string }
  | { kind: 'shipment'; id: string }
  | { kind: 'shipments' }
  | { kind: 'shipmentList'; label: string; tab?: string; view?: string; from?: 'shipments' | 'exceptions' | 'bookings' }
  | { kind: 'exceptions' }
  | { kind: 'bookings' }
  | { kind: 'carriers' }
  | { kind: 'carrierList'; q?: string }
  | { kind: 'carrier'; id: string }
  | { kind: 'lanes' }
  | { kind: 'lane'; id: string }
  | { kind: 'other' }
  /** Sends the text to the AI as a normal message. */
  | { kind: 'ask'; text: string }
  // Carrier workspace (assistant-guide.carrier.ts): the carrier's own shipments, fleet and billing.
  | { kind: 'cShipments' }
  | { kind: 'cLoads'; view: CarrierLoadView; label: string; filter?: { field: 'origin' | 'destination' | 'truckType'; value: string } }
  | { kind: 'cSearch'; q: string }
  | { kind: 'cLoad'; id: string }
  | { kind: 'cAssign'; id: string; truck?: string }
  | { kind: 'cForm'; id: string; form: CarrierFormKind; claim?: string }
  /** Prepares a carrier action as a card (nothing changes until Confirm). */
  | { kind: 'cPrepare'; action: GuideAction; label: string }
  | { kind: 'cAdvances'; id: string }
  | { kind: 'cFleet'; what?: 'trucks' | 'drivers' }
  | { kind: 'cBilling' }
  | { kind: 'cApprovals' }
  | { kind: 'cPerformance' };

export interface GuideOption {
  label: string;
  intent: GuideIntent;
  /** A short count or note shown beside the label, e.g. "4". */
  hint?: string;
}

/** A compact selectable record (shipment, carrier, lane). */
export interface GuideRecord {
  id: string;
  title: string;
  subtitle?: string;
  meta?: string;
  /** Trip status code, shown as the app's status chip. */
  status?: string;
  /** A plain chip (carrier status, lane rule). */
  badge?: string;
  /** The badge's colour (carrier shipment stages use the app's own tones). */
  tone?: Tone;
  intent?: GuideIntent;
}

/** A read-only summary of one record, with its fields as label/value lines. */
export interface GuideDetail {
  title: string;
  status?: string;
  badge?: string;
  tone?: Tone;
  lines: { label: string; value: string }[];
}

/** The click-first parts of an assistant message. */
export interface GuideBlock {
  /** The choices for the next step. */
  options?: GuideOption[];
  records?: GuideRecord[];
  detail?: GuideDetail;
  /** Buttons that open an existing page (the panel closes). */
  links?: { label: string; href: string; primary?: boolean }[];
  /** A search box; typed text in the composer answers it too. */
  search?: { placeholder: string; target: 'shipment' | 'carrier' | 'load' };
  /** A labelled row of shortcut chips placed before a form, e.g. "Repeat a recent shipment". */
  recent?: { label: string; options: GuideOption[] };
  /** Small navigation chips: back to the previous step, main menu. */
  nav?: GuideOption[];
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
}

export interface AssistantMessageRecord {
  action?: AssistantAction | null;
  /** Up to 4 short next messages the user can tap (absent on older backends). */
  suggestions?: string[];
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface ConversationListResponse {
  conversations: AssistantConversation[];
}

export interface ConversationDetailResponse {
  conversation: AssistantConversation;
  messages: AssistantMessageRecord[];
}

export interface TripRef {
  number: string;
  id: string;
  /** Server-built link: shipper /trips/{id}, carrier /carrier/loads/{id}. */
  href?: string;
}

/** Events of POST /messages/stream. */
export type AssistantStreamEvent =
  | { event: 'conversation'; data: { conversationId: string } }
  | { event: 'tool'; data: { name: string; label: string } }
  | { event: 'status'; data: { text: string } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'done'; data: { reply: string; toolsUsed: string[]; trips: TripRef[]; action?: AssistantAction | null; suggestions?: string[]; form?: AssistantForm } }
  | { event: 'action'; data: AssistantAction }
  | { event: 'error'; data: { code: string; message: string } };

export interface ChatError {
  code: string;
  message: string;
  /** True when sending the same text again can help. */
  retryable: boolean;
}

export interface ChatMessage {
  /** Local id for new messages, server id for loaded history. */
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'streaming' | 'done' | 'stopped' | 'error';
  trips: TripRef[];
  attachments?: AttachmentRef[];
  action?: AssistantAction | null;
  suggestions?: string[];
  form?: AssistantForm;
  /** Set when the text was spoken and transcribed. */
  source?: 'voice';
  error?: ChatError;
  /** Click-first content of a guided reply (options, records, links). */
  guide?: GuideBlock;
  /** A guided reply that is loading: what it is looking up. */
  pendingLabel?: string;
  /** The guided booking's answers: "Change details" on its card reopens the form with them. */
  changeIntent?: GuideIntent;
  /** A failed guided reply: the step to run again on Retry. */
  retryIntent?: GuideIntent;
}
