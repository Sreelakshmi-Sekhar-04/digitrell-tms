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
  /** Contract booking: room left with this carrier, e.g. "12 of 40 left this month". */
  left?: string;
  note?: string;
  warn?: boolean;
  selected: boolean;
}

export interface ActionSelect {
  key: 'carriers';
  label: string;
  min: 1;
  /** Exactly one may be chosen (a contract enquiry goes to one carrier). */
  single?: boolean;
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
  result?: { message?: string; href?: string; tripId?: string; tripNumber?: string; swapped?: boolean } | null;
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
  /** An optional answer of an action form that is asked on its own, not grouped under Add details. */
  each?: boolean;
  /** Asked only when the field with this key holds an amount above 0 (who pays an extra cost). */
  askIf?: string;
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
    /** This shipper's own record: "80% on time (4 of 5)" or "No history with you yet". */
    onTimeText?: string;
    recommended: boolean;
    reason: string | null;
    overBudget: boolean;
    /** Room left with this carrier ("12 of 40 left this month"), when it has a limit. */
    left?: string | null;
    /** Most serious warning from this shipper's own history with the carrier. */
    warning?: string | null;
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
  | 'invoiced'
  | 'lr';

/** Small forms the carrier chat asks before preparing an action (each maps to one server action). */
export type CarrierFormKind = 'decline' | 'location' | 'delivered' | 'problem' | 'resume' | 'pod' | 'invoice' | 'dispute' | 'lr';

/** One document of a shipment, as the chat lists it: View opens it, Download saves it. Only this user's own (the API checks again). */
export interface ChatDoc {
  key: string;
  /** "LR STC-LR-06079", "POD photo", "Invoice INV-12". */
  label: string;
  /** A second line: valid until, void and replaced by, amount. */
  sub?: string;
  void?: boolean;
  /** API path of the file; absent = a number only (an e-way bill), nothing to open. */
  path?: string;
  /** The file is a page (the LR, the invoice) and not a stored photo. */
  html?: boolean;
  /** Download name without a type, e.g. "LR-STC-LR-06079"; the type comes from the file. */
  filename: string;
}

/** What a click in the guided (click-first) chat asks for. Each one maps to an existing page or API. */
export type GuideIntent =
  | { kind: 'menu' }
  | { kind: 'book'; prefill?: Record<string, string | number>; label?: string; start?: 'repeat' | 'new' }
  | { kind: 'track' }
  | { kind: 'search'; q: string }
  | { kind: 'shipment'; id: string }
  | { kind: 'shipments' }
  /** The documents of one shipment (by id, or by number to look up); `only` shows one kind (a typed "show LR for SH-1"). */
  | { kind: 'docs'; id?: string; q?: string; only?: 'LR' | 'POD' | 'INVOICE' | 'EWAY' | 'PHOTO' }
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
  | { kind: 'cAssign'; id: string; truck?: string; direct?: boolean }
  | { kind: 'cForm'; id: string; form: CarrierFormKind; claim?: string }
  /** A shipment on hold: the steps of proposing a fix (its kind, then for a swap the truck and driver). */
  | { kind: 'cFix'; id: string; fix?: string; truck?: string; driver?: string }
  /** Prepares a carrier action as a card (nothing changes until Confirm). */
  | { kind: 'cPrepare'; action: GuideAction; label: string }
  | { kind: 'cAdvances'; id: string }
  | { kind: 'cFleet'; what?: 'trucks' | 'drivers' }
  | { kind: 'cBilling' }
  | { kind: 'cApprovals' }
  | { kind: 'cPerformance' }
  /** One-tap steps of the carrier chat's update messages: accept now, then assign the suggested pair (no confirm card). */
  | { kind: 'nAccept'; id: string }
  | { kind: 'nAssignStep'; id: string }
  | { kind: 'nAssign'; id: string; truckId: string; driverId: string }
  | { kind: 'nLater' }
  /** Makes a driver app link for the driver of load `id`. */
  | { kind: 'nInvite'; id: string; driverId: string; name: string }
  /** "Show all (22)" of a grouped update: the full list replaces the short one in place. */
  | { kind: 'expand'; msg: string; content: string; guide: GuideBlock };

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
  /** More lines of a record row (each wraps): the details of a past trip. */
  lines?: string[];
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
  /** How many choices show before More options (default 2). */
  visible?: number;
  /** The choices for the next step. */
  options?: GuideOption[];
  /** A one-time driver app link with Copy. Kept on screen only: never saved with the chat (assistant-persist.utils). */
  invite?: { url: string; again: GuideOption };
  records?: GuideRecord[];
  detail?: GuideDetail;
  /** Documents with View and Download (the message shows them even after the chat has moved on). */
  docs?: ChatDoc[];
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
  picker?: { key: string; talk: string; kind: 'date' | 'time' | 'datetime'; min?: string; max?: string; value?: string; day?: string; label: string };
  /** A small inline form that saves a new address for the side being asked. */
  newAddress?: { key: 'pickup' | 'drop'; talk: string; name: string };
}

export interface AssistantMessageRecord {
  /** Typed in the General chat: it stays there. */
  general?: boolean;
  action?: AssistantAction | null;
  /** Up to 4 short next messages the user can tap (absent on older backends). */
  suggestions?: string[];
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  /** The shipment this message is about (the backend adds these; absent on older backends). */
  tripId?: string | null;
  trip?: MessageTrip;
}

/** Shipment details the server sends with a message, for the By shipment view. */
export interface MessageTrip {
  number: string;
  route?: string | null;
  status?: string | null;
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
  | { event: 'done'; data: { reply: string; toolsUsed: string[]; trips: TripRef[]; action?: AssistantAction | null; suggestions?: string[]; form?: AssistantForm; tripId?: string | null; trip?: MessageTrip } }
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
  /** The shipment this message is about, when known (server, or the notification that made it). */
  tripId?: string | null;
  trip?: MessageTrip;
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
  /** The choices already taken in this message (shown ticked, no longer tappable); kept in the saved chat. */
  chosen?: string[];
  /** An update message: its choices stay live until each is used, not until the user's next message. */
  keepLive?: boolean | 'group';
  /** A guided reply that is loading: what it is looking up. */
  pendingLabel?: string;
  /** The guided booking's answers: "Edit details" on its card reopens the form with them. */
  changeIntent?: GuideIntent;
  /** A failed guided reply: the step to run again on Retry. */
  retryIntent?: GuideIntent;
  /** The chat of the "By shipment" view it was written in (a group key); unset = grouped by what it is about. */
  chatKey?: string;
  /** Kept for its shipment's chat after New chat: not part of the Timeline or General any more. */
  archived?: boolean;
  /** The conversation a kept message was said in (a card is refreshed from it). */
  conversationId?: string;
}

/** One value of the booking summary that can be changed in the card itself. */
export interface SummaryEdit {
  key: string;
  label: string;
  /** goods: material, packages and unit; weight: number and unit; carriers: contract carriers to tick. */
  kind: 'choice' | 'date' | 'time' | 'datetime' | 'number' | 'text' | 'goods' | 'weight' | 'carriers';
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
  /** The carriers the user unticked, so they stay unticked when the summary is prepared again. */
  onUnticked?: (ids: string[]) => void;
}
