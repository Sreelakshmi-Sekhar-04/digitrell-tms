/** Shapes of /api/assistant (see backend assistant.mapper.ts and assistant.service.ts). */
import type { Tone } from '@/components/ui/Chip';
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
  /** A server default (not chosen by the user): shown selected, but not listed as "Already have" until touched. */
  isDefault?: boolean;
  /** Pickup and drop: up to 3 recent addresses (a subset of options), shown as one-tap chips. */
  recentOptions?: string[];
  /** Truck type: option -> capacity text, e.g. "15–18 T". */
  optionHints?: Record<string, string>;
  /** How the chat asks for this answer, as one short question. Absent: worded from the label. */
  question?: string;
  /** What the chat says when the user does not know the answer. */
  help?: string;
  /** Number and text fields: values worth offering as one-tap answers, most likely first. Only from real data. */
  quick?: string[];
}

/** GET /assistant/guide/booking-carriers: what this lane, truck and date offers (labels as in the form). */
export interface BookingCarriers {
  ready: boolean;
  message: string | null;
  modes: { mode: 'CONTRACT' | 'BROADCAST'; label: string }[];
  carriers: {
    id: string;
    option: string;
    name: string;
    rate: number;
    transitDays: number | null;
    onTimePct: number | null;
    recommended: boolean;
    reason: string | null;
    overBudget: boolean;
  }[];
  broadcast: { count: number; notJoined: number };
  defaultWindowHours: number;
}

/** Inputs the assistant needs, answered by tapping instead of typing. */
export interface AssistantForm {
  id: string;
  title: string;
  /** Said once, before the first question. */
  intro?: string;
  fields: AssistantFormField[];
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
  | { kind: 'book'; prefill?: Record<string, string | number>; label?: string; start?: 'repeat' | 'new' }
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
  // The conversation engine (useAssistantTalk): answers to the open question and what surrounds it.
  /** A tapped answer. `talk` is the conversation it belongs to; an answer of an old conversation is ignored. */
  | { kind: 'answer'; talk: string; key: string; value: string }
  | { kind: 'skip'; talk: string; key: string }
  /** Asks a question again (to change its answer). */
  | { kind: 'again'; talk: string; key: string }
  /** What to do when the user does not know the answer. */
  | { kind: 'recover'; talk: string; key: string }
  | { kind: 'stop'; talk: string }
  | { kind: 'resume'; talk: string }
  /** A small step of the open conversation (help me choose, enter details, pick a date...). */
  | { kind: 'act'; talk: string; act: string; arg?: string }
  /** Said as typed text (a suggestion from the AI). */
  | { kind: 'say'; text: string }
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
  /** What the answer is when it differs from the label (a carrier id, a truck name). */
  value?: string;
  /** A second line in a list row. */
  sub?: string;
  /** Marks the server's recommended choice. */
  suggested?: boolean;
}

/** One choice of a reply, whatever it came from (see utils/assistant-talk/chips.ts). */
export interface GuideChip {
  kind: 'option' | 'record' | 'link' | 'nav';
  label: string;
  value: string;
  hint?: string;
  sub?: string;
  suggested?: boolean;
  intent?: GuideIntent;
  href?: string;
  primary?: boolean;
  record?: GuideRecord;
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
  /** An open search: typed text in the composer is the search term. */
  search?: { placeholder: string; target: 'shipment' | 'carrier' | 'load' };
  /** Small navigation chips: back to the previous step, main menu. */
  nav?: GuideOption[];
  /** The conversation's own choices, already in order (a question's answers, skip, recovery...). */
  chips?: GuideChip[];
  /** The expanded More options: every remaining choice as one compact list. */
  list?: GuideChip[];
  /** A tick list with Done (also the More list of a question that takes several answers). */
  multi?: { key: string; talk: string; options: GuideChip[]; extras?: GuideChip[] };
  /** A date, time or date-time input answering the open question. */
  picker?: { key: string; talk: string; kind: 'date' | 'time' | 'datetime'; min?: string; max?: string; day?: string; label: string };
  /** How many choices show before More options (default two). */
  visible?: number;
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
  /** When the message was made (ISO). */
  at?: string;
  /** The question of the open conversation this message asks. */
  talk?: { id: string; key: string };
  /** More options were already opened for this message. */
  expanded?: boolean;
  /** The first message of a fresh chat. */
  greeting?: boolean;
  /** Sent to the AI but not shown (the answers of a form are already in the chat). */
  hidden?: boolean;
  /** A guided reply that is loading: what it is looking up. */
  pendingLabel?: string;
  /** The guided booking's answers: "Edit details" on its card reopens the form with them. */
  changeIntent?: GuideIntent;
  /** A failed guided reply: the step to run again on Retry. */
  retryIntent?: GuideIntent;
}

/** One value of the booking summary that can be changed in the card itself. */
export interface SummaryEdit {
  key: string;
  label: string;
  /** goods: material, packages and unit; weight: number and unit; carriers: contract carriers to tick. */
  kind: 'choice' | 'date' | 'time' | 'number' | 'text' | 'goods' | 'weight' | 'carriers';
  /** The value as the input holds it (a time is HH:mm; carriers are comma-joined ids). */
  value: string;
  options?: { label: string; value: string; hint?: string }[];
  /** goods: the package count; weight: the unit. */
  second?: string;
  /** goods: the package unit. */
  third?: string;
  unitOptions?: string[];
  min?: string;
  max?: string;
}

/** The booking summary of the open conversation: which lines can be edited in place, and which values were suggested. */
export interface BookingEditor {
  /** The editor behind a summary line (by its label); null when the line is not edited here. */
  rowFor: (label: string) => SummaryEdit | null;
  /** True when the line shows a value filled by a suggestion (a repeated shipment, a usual route, the next date). */
  suggested: (label: string) => boolean;
  /** Optional details that are not on the summary yet. */
  extras: SummaryEdit[];
  /** Checks the change and prepares the summary again; resolves to the reason when it is refused. */
  save: (key: string, value: string, second?: string, third?: string) => Promise<string | null>;
}

/** A pickup slot (server: GET /bookings/slots and /assistant/guide/booking-slots). */
export interface PickupSlot {
  /** "09:00", India time. */
  time: string;
  booked: number;
  available: boolean;
  reason?: 'FULL';
}
export interface PickupSlots {
  date: string;
  address: string;
  hours: string | null;
  /** False when the address has no working hours saved: the whole day is offered. */
  hoursKnown: boolean;
  /** Trucks per slot at this pickup; null = no limit. */
  capacity: number | null;
  slots: PickupSlot[];
  /** When the day has no free slot: the next days that have one, with their first free time. */
  alternatives: { date: string; time: string }[];
}

/**
 * A grouped step of the chat booking, answered in one card: pickup and drop together, date and slot together, or the
 * goods with quantity and total weight. Values the card starts with may come from history (marked suggested).
 */
export interface BookingStepView {
  key: 'route' | 'when' | 'goods';
  /** The fields of the card (route: pickup, drop; goods: goods, weight), with the values they start with. */
  fields: SummaryEdit[];
  /** Keys whose value came from history or a suggestion. */
  suggested: string[];
  /** when: the pickup place (its label) whose slots are shown, the date to start on and the usual time. */
  pickup?: string;
  date?: string;
  usualTime?: string | null;
  /** when: reads the slots of a day. */
  loadSlots?: (date: string) => Promise<PickupSlots>;
  /** Where a value came from ("SH-1042"), said beside suggested values. */
  from?: string | null;
  /** goods: the user's usual goods, each filling the card in one tap. */
  presets?: { label: string; values: Record<string, string> }[];
  /** Checks the values with the booking's own rules and moves on; resolves to the reason when refused. */
  submit: (values: Record<string, string>) => Promise<string | null>;
}
