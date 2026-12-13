/** Shapes of /api/assistant (see backend assistant.mapper.ts and assistant.service.ts). */
export interface AssistantConversation {
  id: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ActionStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';

export interface AssistantAction {
  id: string;
  kind: string;
  title: string;
  lines: { label: string; value: string }[];
  status: ActionStatus;
  expiresAt: string;
  confirmLabel?: string;
  danger?: boolean;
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
}

/** Inputs the assistant needs, answered by tapping instead of typing. */
export interface AssistantForm {
  id: string;
  title: string;
  fields: AssistantFormField[];
  /** Set on the chat's own Book a shipment form: its answers are prepared directly (not sent to the AI as text). */
  guided?: 'booking';
}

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
  | { kind: 'ask'; text: string };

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
  intent?: GuideIntent;
}

/** A read-only summary of one record, with its fields as label/value lines. */
export interface GuideDetail {
  title: string;
  status?: string;
  badge?: string;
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
  search?: { placeholder: string; target: 'shipment' | 'carrier' };
  /** Small navigation chips: back to the previous step, main menu. */
  nav?: GuideOption[];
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
  /** A failed guided reply: the step to run again on Retry. */
  retryIntent?: GuideIntent;
}
