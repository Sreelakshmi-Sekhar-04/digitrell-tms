'use client';

/**
 * The one open conversation of the chat: a booking, a carrier action's form, or the AI's request_details form. Every
 * question is its own assistant message, every answer a user bubble. Answers are taps or typed text, checked by the
 * rules that already exist, over the APIs that already exist. Nothing is created until Confirm on the card.
 */
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { localId, type useAssistantChat } from '@/hooks/useAssistantChat';
import { userMsg, type QuickResult, type useAssistantGuide } from '@/hooks/useAssistantGuide';
import { BOOK_FALLBACK, missingRoute } from '@/utils/assistant-guide.utils';
import { onDay } from '@/utils/availability-text.utils';
import { suggestedFleetText } from '@/utils/booking-trucks.utils';
import { parseAnswer, type Parsed } from '@/utils/assistant-talk/answer';
import {
  answerLines,
  applyChange,
  contractIds,
  deriveCarriers,
  isBroadcast,
  isContract,
  laneSig,
  outValues,
  truckKey,
  validateBooking,
  withContracts,
  type Values,
} from '@/utils/assistant-talk/booking.utils';
import { mergeChips, PLACE_SEP } from '@/utils/assistant-talk/chips';
import {
  fieldOf,
  formValueOk,
  isBooking,
  isOptional,
  keysOf,
  modeOf,
  needsAnswer,
  newTalk,
  nextKey,
  questionOfField,
  val,
  unsuggest,
  type BookingHabits,
  type RecentShipment,
  type TalkState,
} from '@/utils/assistant-talk/flow';
import { nextPickup, pickupWords } from '@/utils/booking-suggest.utils';
import { istDate } from '@/utils/date.utils';
import { MAX_DAYS_AHEAD } from '@/utils/assistant-schedule.utils';
import { rupees } from '@/utils/format.utils';
import { plusDays } from '@/utils/assistant-talk/parse';
import {
  bareTarget,
  changeTarget,
  isDone,
  greetBack,
  isBack,
  isGreeting,
  isHelp,
  isNo,
  isSkip,
  isStop,
  isUnsure,
  looksLikeQuestion,
  asksAbout,
  matchMenu,
  SHIPMENT_NUMBER_RE,
  docRequest,
  fixTypos,
  wantsRepeat,
  wantsPastShipments,
  modeWord,
  topicsOf,
} from '@/utils/assistant-talk/phrases';
import { cleanPrefill } from '@/utils/assistant-talk/prefill';
import { fillFrom, isQuickForm, newQuickState, nextQuickKey, needsQuick, QUICK_KEYS, quickHolds, quickKeyOf, routeSig, TRIP_EXTRAS } from '@/utils/assistant-talk/quick';
import {
  ack,
  actChip,
  addDetailsQuestion,
  anythingElse,
  ask,
  choicesFor,
  editChoices,
  MENU_CHIP,
  NEEDED,
  NEEDED_GENERIC,
  noRate,
  noTruck,
  NOT_CAUGHT,
  pickerAsked,
  recover,
  resumeChip,
  answerChip,
  suggestedTrucks,
  placeChips,
  quickEditChoices,
  routeAsked,
  templateChip,
  type Asked,
} from '@/utils/assistant-talk/questions';
import type { SessionUser } from '@/types/auth.types';
import type { Address } from '@/types/master.types';
import type { RouteAvailabilityData } from '@/types/booking.types';
import type {
  AssistantForm,
  BookingCarriers,
  BookingEditor,
  SummaryEdit,
  ChatMessage,
  GuideBlock,
  GuideChip,
  GuideIntent,
  GuideOption,
} from '@/types/assistant.types';

type Chat = ReturnType<typeof useAssistantChat>;
type Guide = ReturnType<typeof useAssistantGuide>;

export interface TalkEnv {
  carrier: boolean;
  user: SessionUser | null;
  menu: GuideOption[];
  /** The files waiting in the composer (the signed POD photo): sent with an action that asks for them. */
  files: { ids: () => string[]; clear: () => void };
}

/** What typed text with nothing open turned into. */
export type FreeResult = 'ai' | 'handled' | { run: GuideIntent; said: string };

interface BookingFormRes {
  form: AssistantForm;
  recent: RecentShipment[];
  suggestions?: BookingHabits;
  slots?: { iso: string; label: string }[];
}

/** The summary's lines and the answer each one edits. */
const LINE_KEYS: Record<string, string> = {
  Pickup: 'pickup',
  Drop: 'drop',
  'Pickup date': 'pickupDate',
  'Reporting at': 'reportingAt',
  'Expected delivery': 'expectedDeliveryAt',
  Truck: 'truckType',
  'Body type': 'bodyType',
  Material: 'material',
  Packages: 'material', // the goods editor holds the count and unit too
  Weight: 'weight',
  Budget: 'budget',
  Reference: 'reference',
  Notes: 'notes',
  'Receiver contact': 'receiverContact',
  'Delivery order no.': 'deliveryOrderNo',
  'Carrier search': 'contracts',
};
/** The answers behind one summary line (a suggestion mark covers them all). */
const LINE_COVERS: Record<string, string[]> = {
  material: ['material', 'packageQty', 'packageUnit'],
  weight: ['weight', 'weightUnit'],
};
const EXTRA_KEYS = ['bodyType', 'budget', 'reference', 'deliveryOrderNo', 'receiverContact', 'notes'];

interface Slot {
  id: string | null;
}

const now = () => new Date().toISOString();
let talkSeq = 0;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const WHAT: Record<string, string> = {
  sourcingMode: 'the method',
  pickup: 'the pickup',
  drop: 'the drop',
  truckType: 'the truck',
  material: 'the material',
  packageQty: 'the packages',
  packageUnit: 'the package type',
  weight: 'the weight',
  weightUnit: 'the weight unit',
  pickupDate: 'the pickup date',
  reportingAt: 'the reporting time',
  contracts: 'the carriers',
  budget: 'the budget',
};

export function useAssistantTalk(chat: Chat, guide: Guide, env: TalkEnv) {
  const tRef = useRef<TalkState | null>(null);
  const [, setTick] = useState(0);
  const rerender = () => setTick((n) => n + 1);
  const seenEpoch = useRef(chat.epoch);

  // New chat, or another chat opened: the open conversation belongs to the old one.
  useEffect(() => {
    if (seenEpoch.current === chat.epoch) return;
    seenEpoch.current = chat.epoch;
    tRef.current = null;
    rerender();
  }, [chat.epoch]);

  const { epochRef, appendLocal, patchMessage } = chat;
  const stale = (T: TalkState, mine: number) => epochRef.current !== mine || tRef.current !== T;

  // ---------- messages ----------

  const assistantMsg = (a: Asked, T: TalkState | null, key?: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
    id: localId('t'),
    role: 'assistant',
    content: a.text,
    status: 'done',
    trips: [],
    at: now(),
    ...(T && key ? { talk: { id: T.id, key } } : {}),
    guide: { chips: a.chips, ...(a.multi ? { multi: a.multi } : {}), ...(a.picker ? { picker: a.picker } : {}), ...(a.newAddress ? { newAddress: a.newAddress } : {}), ...(a.visible ? { visible: a.visible } : {}) },
    ...extra,
  });

  const typing = (slot: Slot, label = 'One moment…') => {
    if (slot.id) return;
    const id = localId('t');
    slot.id = id;
    appendLocal([{ id, role: 'assistant', content: '', status: 'streaming', trips: [], pendingLabel: label, at: now() }]);
  };
  const emit = (slot: Slot, m: ChatMessage) => {
    if (slot.id) {
      const { id: _id, ...rest } = m;
      void _id;
      patchMessage(slot.id, { ...rest, status: 'done', pendingLabel: undefined });
      slot.id = null;
    } else appendLocal([m]);
  };
  const dropSlot = (slot: Slot) => {
    if (slot.id) patchMessage(slot.id, { hidden: true, status: 'done', pendingLabel: undefined });
    slot.id = null;
  };
  /** A plain message of the assistant (no question). */
  const tell = (a: Asked, slot: Slot = { id: null }) => emit(slot, assistantMsg(a, null));

  /** Claims the chat for one step. False when the chat is busy and the step did not run. */
  const withBusy = async (fn: (mine: number) => Promise<void>): Promise<boolean> => {
    const mine = guide.claim();
    if (mine === null) return false;
    try {
      await fn(mine);
    } finally {
      guide.release(mine);
    }
    return true;
  };

  // ---------- asking ----------

  // ---------- the short booking ----------

  /** What is sent: the five answers, and what the user changed on the card. The server suggests everything else. */
  const quickValues = (Q: NonNullable<TalkState['quick']>, v: Values): Values =>
    Object.fromEntries([...QUICK_KEYS, ...Q.own].map((k) => [k, (v[k] ?? '').trim()]).filter(([, x]) => x));

  /** Puts a prepared card in the chat: in place of the card it changes, or as a new message. */
  const showCard = (T: TalkState, r: Extract<QuickResult, { kind: 'card' }>, replaceId?: string) => {
    const Q = T.quick!;
    const old = Q.card;
    const keep = r.action.select && Q.off.length ? r.action.select.options.map((o) => ({ ...o, selected: !Q.off.includes(o.id) })) : null;
    const action = keep?.some((o) => o.selected) ? { ...r.action, select: { ...r.action.select!, options: keep } } : r.action;
    const msg: Partial<ChatMessage> = { content: r.reply, action, changeIntent: { kind: 'act', talk: T.id, act: 'edit' }, at: now() };
    const id = replaceId ?? localId('t');
    if (replaceId) patchMessage(id, msg);
    else appendLocal([{ id, role: 'assistant', status: 'done', trips: [], content: '', ...msg }]);
    // The server already retired the card it replaces.
    if (old && old.messageId !== id) patchMessage(old.messageId, { hidden: true });
    Q.card = { messageId: id, actionId: action.id };
    T.values = { ...r.values };
    T.suggested = r.suggested;
    T.phase = 'review';
    T.current = null;
    T.sub = null;
    rerender();
  };

  /** The past bookings of the chosen route. A late answer for an earlier route is ignored. */
  async function loadRoute(T: TalkState, mine: number): Promise<'ok' | 'stale'> {
    const Q = T.quick!;
    const sig = routeSig(T.values);
    Q.route.want = sig;
    let recent: RecentShipment[] = [];
    try {
      const r = await api<{ recent: RecentShipment[] }>(`/assistant/guide/route-templates?${new URLSearchParams({ pickup: val(T, 'pickup'), drop: val(T, 'drop') })}`);
      recent = (r.recent ?? []).filter((x) => x.values?.material && x.values?.weight).slice(0, 3);
    } catch {
      recent = []; // No suggestions is not an error: the next question is asked.
    }
    if (stale(T, mine) || Q.route.want !== sig || routeSig(T.values) !== sig) return 'stale';
    Q.route = { sig, recent, want: sig };
    return 'ok';
  }

  /** The next of the five questions; the card once all are answered. */
  async function quickNext(T: TalkState, mine: number, lead = '', slot: Slot = { id: null }): Promise<void> {
    const Q = T.quick!;
    for (let guard = 0; guard < 8; guard++) {
      if (stale(T, mine)) return dropSlot(slot);
      const key = nextQuickKey(T);
      if (key === null) return prepareQuick(T, mine, lead, slot);
      if (key === 'route') {
        typing(slot, 'Looking at your past bookings…');
        if ((await loadRoute(T, mine)) === 'stale') return dropSlot(slot);
        if (Q.route.recent.length === 0) continue;
        // The trips and the next question are one message.
        const after = nextQuickKey(T);
        return askWith(T, after ?? 'route', routeAsked(T, after, lead), slot);
      }
      return askKey(T, key, lead, slot);
    }
  }

  /** A past booking of this route in one tap: its goods, weight and the next valid day at its usual time. */
  async function useRoutePast(T: TalkState, mine: number, index: number) {
    const r = T.quick?.route.recent[index];
    if (!r) return;
    const Q = T.quick!;
    const v = fillFrom(r, T.form.fields, T.habits?.usualTime);
    // The trip fills only what is still missing: an answer the user already gave (their date and time, their material) stays.
    const known = (k: string) => !needsQuick(T, k);
    const rest: Values = {};
    if (!known('material') && v.material) rest.material = v.material;
    if ((!known('weight') || !known('weightUnit')) && v.weight) Object.assign(rest, { weight: v.weight, weightUnit: v.weightUnit ?? '' });
    if (!known('reportingAt') && v.reportingAt) Object.assign(rest, { pickupDate: v.pickupDate ?? '', reportingAt: v.reportingAt });
    // Its packages, truck and body type too, so the card matches what was tapped (only when the goods and weight are the trip's).
    const { kept } = cleanPrefill(T.form.fields, r.values);
    const sameGoods = !!rest.weight && (rest.material !== undefined || val(T, 'material').toLowerCase() === String(r.values.material ?? '').toLowerCase());
    const extras = sameGoods ? Object.fromEntries(TRIP_EXTRAS.filter((k) => kept[k]).map((k) => [k, kept[k]!])) : {};
    T.values = { ...T.values, ...rest, ...extras };
    Q.own = [...new Set([...Q.own, ...Object.keys(extras)])];
    Q.fromCard = Object.keys(extras);
    T.suggested = [...new Set([...T.suggested, ...Object.keys(rest)])];
    await proceed(T, mine, 'Great, same as last time.');
  }

  /** The AI asked for these details: they go to it as one message. */
  async function finishAi(T: TalkState, mine: number, slot: Slot) {
    dropSlot(slot);
    const Q = T.quick!;
    const lines = (Q.aiForm?.fields ?? [])
      .map((f) => {
        const raw = f.key === 'pickupAt' ? val(T, 'reportingAt') : val(T, f.key);
        if (!raw) return '';
        if (f.key === 'weight') return `${f.label}: ${raw} ${val(T, 'weightUnit')}`.trim();
        return `${f.label}: ${raw}${f.unit ? ' ' + f.unit : ''}`;
      })
      .filter(Boolean)
      .join('\n');
    tRef.current = null;
    rerender();
    await chat.send(lines, [], undefined, { hidden: true });
    void mine;
  }

  /** All five are answered: the server works out the rest and the card is shown. A refusal re-asks only what it is about. */
  async function prepareQuick(T: TalkState, mine: number, lead: string, slot: Slot) {
    const Q = T.quick!;
    if (Q.aiForm) return finishAi(T, mine, slot);
    if (lead) tell({ text: lead, chips: [] }, slot);
    typing(slot, 'Preparing your booking…');
    // Other goods are packed their own way.
    if (Q.lastMaterial && Q.lastMaterial !== val(T, 'material')) Q.own = Q.own.filter((k) => k !== 'packageQty' && k !== 'packageUnit');
    T.phase = 'review';
    T.current = null;
    T.sub = null;
    rerender();
    let r = await guide.quickBooking(quickValues(Q, T.values), mine, Q.fromCard);
    // A value the tapped trip brought that the server no longer takes (a truck with no carrier): it is suggested instead, never asked.
    if (r.kind === 'refused' && Q.fromCard.length && Object.keys(r.fields).every((k) => Q.fromCard.includes(k) || quickKeyOf(k) === '_')) {
      Q.own = Q.own.filter((k) => !Q.fromCard.includes(k));
      Q.fromCard = [];
      r = await guide.quickBooking(quickValues(Q, T.values), mine);
    }
    // A delivery time set on an earlier card can stop fitting a new pickup: the suggestion takes its place, and it is said.
    if (r.kind === 'refused' && !r.freeDays?.length && r.fields.expectedDeliveryAt && Q.own.includes('expectedDeliveryAt')) {
      Q.own = Q.own.filter((k) => k !== 'expectedDeliveryAt');
      T.values = { ...T.values, expectedDeliveryAt: '' };
      tell({ text: 'Your delivery time no longer fits the new pickup, so the suggested one is on the card.', chips: [] });
      r = await guide.quickBooking(quickValues(Q, T.values), mine, Q.fromCard);
    }
    if (stale(T, mine) || r.kind === 'stale') return dropSlot(slot);
    if (r.kind === 'refused' && r.freeDays?.length) {
      // No carrier is free that day: the nearest free days are taps that book the same load on that day, at the same time.
      const time = val(T, 'reportingAt').slice(11, 16) || '09:00';
      T.phase = 'asking';
      emit(slot, assistantMsg({ text: r.error, chips: r.freeDays.map((d) => actChip(T, d.label, 'when', `${d.date}T${time}`)) }, null));
      return rerender();
    }
    if (r.kind === 'refused') {
      const entries = Object.entries(r.fields);
      const keys = [...new Set(entries.map(([k]) => quickKeyOf(k)).filter((k) => k !== '_'))];
      T.phase = 'asking';
      if (keys.length === 0) {
        emit(slot, assistantMsg({ text: `${r.error} Shall I try again?`, chips: [actChip(T, 'Try again', 'submit'), actChip(T, 'Edit details', 'edit')] }, null));
        return rerender();
      }
      const words = entries.find(([k]) => quickKeyOf(k) === keys[0])?.[1] ?? r.error;
      const cleared = Object.fromEntries(keys.flatMap(quickHolds).map((k) => [k, '']));
      T.values = { ...T.values, ...cleared };
      return askKey(T, keys[0]!, words, slot);
    }
    dropSlot(slot);
    Q.lastMaterial = r.values.material ?? val(T, 'material');
    showCard(T, r);
  }

  /** One change from the card (or typed): the booking is worked out again; the reason when it is refused. */
  async function changeQuick(T: TalkState, mine: number, next: Values, replaceId?: string): Promise<string | null> {
    const Q = T.quick!;
    const changed = Object.keys(next).filter((k) => (next[k] ?? '') !== (T.values[k] ?? ''));
    const before = Q.own;
    const beforeFrom = Q.fromCard;
    // What a tapped trip brought (packages, truck) is suggested again after a new weight or material, unless the user set it.
    Q.fromCard = Q.fromCard.filter((k) => !changed.includes(k));
    if (changed.includes('weight') || changed.includes('material')) {
      Q.own = Q.own.filter((k) => !Q.fromCard.includes(k));
      Q.fromCard = [];
    }
    const repacked = changed.includes('material') ? ['packageQty', 'packageUnit'].filter((k) => !changed.includes(k)) : [];
    // A count and its unit are one answer.
    if (changed.includes('packageQty') || changed.includes('packageUnit')) changed.push('packageQty', 'packageUnit');
    Q.own = [...new Set([...Q.own, ...changed.filter((k) => !QUICK_KEYS.includes(k))])].filter((k) => !repacked.includes(k));
    const r = await guide.quickBooking(quickValues(Q, next), mine, Q.fromCard);
    if (stale(T, mine) || r.kind === 'stale') return 'This booking has moved on.';
    if (r.kind === 'refused') {
      Q.own = before;
      Q.fromCard = beforeFrom;
      return Object.values(r.fields)[0] ?? r.error;
    }
    showCard(T, r, replaceId);
    Q.lastMaterial = T.values.material ?? '';
    return null;
  }

  /** Typed text after the card is shown ("change the drop to Pune"). */
  async function sayQuick(T: TalkState, t: string, user: () => void): Promise<'handled' | 'ai' | 'free'> {
    const ct = changeTarget(t);
    if (T.phase !== 'review' || !ct || ct.key === 'contracts' || !fieldOf(T, ct.key)) return 'free';
    user();
    const p = ct.value ? parseAnswer(T, ct.key, ct.value, false) : null;
    if (!p || !p.ok || p.partial) {
      if (QUICK_KEYS.includes(ct.key)) askKey(T, quickKeyOf(ct.key), 'Sure.');
      else tell({ text: `Tap ${WHAT[ct.key] ?? lower(fieldOf(T, ct.key)!.label)} on the booking above to change it.`, chips: [] });
      return 'handled';
    }
    let next: Values = { ...T.values };
    for (const [k, x] of Object.entries(p.sets)) next = applyChange(next, k, x);
    await withBusy(async (mine) => {
      const why = await changeQuick(T, mine, next);
      if (why && !stale(T, mine)) tell({ text: why, chips: [] });
    });
    return 'handled';
  }

  const askKey = (T: TalkState, key: string, lead = '', slot: Slot = { id: null }) => {
    const notes = T.notes.splice(0).join(' ');
    const a = ask(T, key, [lead, notes].filter(Boolean).join(' '));
    T.current = key;
    T.sub = null;
    T.phase = 'asking';
    if (T.trail[T.trail.length - 1] !== key) T.trail.push(key);
    emit(slot, assistantMsg(a, T, key));
    rerender();
  };

  const askWith = (T: TalkState, key: string, a: Asked, slot: Slot = { id: null }) => {
    T.current = key;
    T.sub = null;
    T.phase = 'asking';
    if (T.trail[T.trail.length - 1] !== key) T.trail.push(key);
    emit(slot, assistantMsg(a, T, key));
    rerender();
  };

  const failedAsked = (T: TalkState, text: string): Asked => ({ text, chips: [actChip(T, 'Try again', 'retry'), MENU_CHIP] });

  // ---------- booking data ----------

  const routeOk = (T: TalkState) => Object.keys(validateBooking(T.values, T.form.fields, ['pickup', 'drop'])).length === 0;

  function availParams(T: TalkState, withWeight: boolean): Record<string, string> | null {
    const mode = modeOf(T);
    if (!mode || !routeOk(T)) return null;
    const p: Record<string, string> = { mode, pickup: val(T, 'pickup'), drop: val(T, 'drop') };
    if (/^\d{4}-\d{2}-\d{2}$/.test(val(T, 'pickupDate'))) p.pickupDate = val(T, 'pickupDate');
    if (val(T, 'bodyType')) p.bodyType = val(T, 'bodyType');
    if (withWeight && Number(val(T, 'weight')) > 0 && val(T, 'weightUnit')) {
      p.weight = val(T, 'weight');
      p.weightUnit = val(T, 'weightUnit');
    }
    return p;
  }

  /** Asks which trucks can be booked on this route. A late answer for an older route is ignored. */
  async function loadAvail(T: TalkState, mine: number, withWeight: boolean): Promise<'ok' | 'error' | 'stale' | 'none'> {
    const p = availParams(T, withWeight);
    if (!p) return 'none';
    const key = JSON.stringify(p);
    const route = [p.mode, p.pickup, p.drop].join('\u001f');
    if (T.av.key === key && T.av.data) return 'ok';
    if (T.av.asked !== route) T.av = { key: '', data: null, asked: route };
    const want = key;
    T.av.key = '';
    T.avWant = want;
    try {
      const d = await api<RouteAvailabilityData>(`/assistant/guide/route-availability?${new URLSearchParams(p)}`);
      if (stale(T, mine) || T.avWant !== want) return 'stale';
      T.av = { key, data: d, asked: route };
      return 'ok';
    } catch (e) {
      if (stale(T, mine)) return 'stale';
      void e;
      return 'error';
    }
  }

  const snapshot = (T: TalkState, truck: string) => {
    const t = suggestedTrucks(T).find((x) => x.truckType === truck);
    T.picked = t ? { truckType: t.truckType, fleet: t.fleet, freeTrucks: t.freeTrucks, text: suggestedFleetText(t, T.av.data ? onDay(T.av.data) : 'today') } : null;
  };

  /** The date is known now: the free trucks are checked again. A change is said, and never blocks. */
  async function recheckFleet(T: TalkState, mine: number): Promise<'ok' | 'stale'> {
    if (!isBooking(T) || !val(T, 'truckType') || T.confirmed !== truckKey(T.values) || !val(T, 'pickupDate')) return 'ok';
    const p = availParams(T, false);
    if (!p || T.av.key === JSON.stringify(p)) return 'ok';
    const r = await loadAvail(T, mine, false);
    if (r === 'stale') return 'stale';
    if (r !== 'ok') return 'ok';
    const truck = val(T, 'truckType');
    const now2 = suggestedTrucks(T).find((x) => x.truckType === truck);
    if (!now2) {
      T.values = { ...T.values, truckType: '' };
      T.confirmed = '';
      T.picked = null;
      T.notes.push(`${truck} is not offered on that date, so let's choose the truck again.`);
      return 'ok';
    }
    const text = suggestedFleetText(now2, T.av.data ? onDay(T.av.data) : 'today');
    if (T.picked && T.picked.truckType === truck && (T.picked.fleet !== now2.fleet || T.picked.freeTrucks !== now2.freeTrucks))
      T.notes.push(`Free trucks changed for ${truck}: it showed "${T.picked.text}", now "${text}". You can still go on.`);
    T.picked = { truckType: truck, fleet: now2.fleet, freeTrucks: now2.freeTrucks, text };
    return 'ok';
  }

  async function prepareTrucks(T: TalkState, mine: number, lead: string, slot: Slot): Promise<'asked' | 'confirmed' | 'stale'> {
    if (T.help) {
      const need = ['weight', 'weightUnit'].find((k) => needsAnswer(T, k));
      if (need) {
        askKey(T, need, lead, slot);
        return 'asked';
      }
    }
    const p = availParams(T, T.help);
    if (!p || T.av.key !== JSON.stringify(p)) {
      typing(slot);
      const r = await loadAvail(T, mine, T.help);
      if (r === 'stale') return 'stale';
      if (r === 'error' || r === 'none') {
        emit(slot, assistantMsg(failedAsked(T, "I couldn't check the trucks just now. Shall I try again?"), T, 'truckType'));
        T.current = 'truckType';
        rerender();
        return 'asked';
      }
    }
    if (suggestedTrucks(T).length === 0) {
      askWith(T, 'truckType', noTruck(T), slot);
      return 'asked';
    }
    const cur = val(T, 'truckType');
    if (cur) {
      if (suggestedTrucks(T).some((x) => x.truckType === cur)) {
        T.confirmed = truckKey(T.values);
        snapshot(T, cur);
        return 'confirmed';
      }
      T.values = { ...T.values, truckType: '' };
      T.confirmed = '';
      T.picked = null;
      T.notes.push(`${cur} is not offered for ${isContract(val(T, 'sourcingMode')) ? 'Contract' : 'Broadcast'} on this route, so let's choose the truck again.`);
    }
    askKey(T, 'truckType', lead, slot);
    return 'asked';
  }

  async function prepareContracts(T: TalkState, mine: number, lead: string, slot: Slot): Promise<'asked' | 'continue' | 'stale'> {
    const sig = laneSig(T.values);
    if (T.lane.key !== sig || !T.lane.data) {
      typing(slot);
      const q = new URLSearchParams({ pickup: val(T, 'pickup'), drop: val(T, 'drop'), truckType: val(T, 'truckType'), pickupDate: val(T, 'pickupDate') });
      if (Number(val(T, 'budget')) > 0) q.set('budget', val(T, 'budget'));
      let data: BookingCarriers | null = null;
      try {
        const d = await api<BookingCarriers>(`/assistant/guide/booking-carriers?${q}`);
        data = d && Array.isArray(d.modes) ? d : null;
      } catch {
        data = null;
      }
      if (stale(T, mine)) return 'stale';
      if (!data || laneSig(T.values) !== sig) {
        if (!data) {
          askWith(T, 'contracts', failedAsked(T, "I couldn't check the carrier rates just now. Shall I try again?"), slot);
          return 'asked';
        }
        return 'continue';
      }
      T.lane = { key: sig, data };
      for (const c of data.carriers) T.names[c.id] = c.name;
    }
    const d = T.lane.data!;
    if (!d.modes.some((m) => m.mode === 'CONTRACT') || d.carriers.length === 0) {
      askWith(T, 'contracts', noRate(T), slot);
      return 'asked';
    }
    const listed = new Set(d.carriers.map((c) => c.id));
    const ids = contractIds(T.values);
    const gone = ids.filter((id) => !listed.has(id));
    if (gone.length) {
      T.values = withContracts(T.values, ids.filter((id) => listed.has(id)));
      const names = gone.map((id) => T.names[id] ?? 'A carrier');
      T.notes.push(`${names.join(', ')} ${gone.length === 1 ? 'has' : 'have'} no rate for this route, truck and date, so I left ${gone.length === 1 ? 'it' : 'them'} out.`);
    }
    // A repeated shipment's contract carrier is ticked again only while it still has a rate for this route, truck and date.
    if (T.wantCarrier && contractIds(T.values).length === 0) {
      const id = T.wantCarrier;
      T.wantCarrier = null;
      const c = d.carriers.find((x) => x.id === id);
      if (c) {
        T.values = withContracts(T.values, [id]);
        T.suggested = [...new Set([...T.suggested, 'contracts'])];
        T.notes.push(`I'll offer it to ${c.name} again, at ${rupees(c.rate)}.`);
      } else {
        const name = (T.from && T.pool[T.from]?.card?.carrier) || 'Your previous carrier';
        T.notes.push(`${name} has no active contract rate for this route, truck and date, so let's choose who to offer it to.`);
      }
    }
    if (contractIds(T.values).length) return 'continue';
    askKey(T, 'contracts', lead, slot);
    return 'asked';
  }

  // ---------- moving on ----------

  async function proceed(T: TalkState, mine: number, lead = '', slot: Slot = { id: null }): Promise<void> {
    if (T.quick) return quickNext(T, mine, lead, slot);
    let said = lead;
    for (let guard = 0; guard < 12; guard++) {
      if (stale(T, mine)) return dropSlot(slot);
      if (isBooking(T) && (await recheckFleet(T, mine)) === 'stale') return dropSlot(slot);
      const key = nextKey(T);
      if (key === null) return finish(T, mine, said, slot);
      if (isBooking(T) && key === 'truckType') {
        const r = await prepareTrucks(T, mine, said, slot);
        if (r === 'asked' || r === 'stale') return;
        continue;
      }
      if (isBooking(T) && key === 'contracts') {
        const r = await prepareContracts(T, mine, said, slot);
        if (r === 'asked' || r === 'stale') return;
        continue;
      }
      askKey(T, key, said, slot);
      return;
    }
  }

  async function finish(T: TalkState, mine: number, lead: string, slot: Slot): Promise<void> {
    dropSlot(slot);
    if (isBooking(T)) return finishBooking(T, mine, lead);
    return finishForm(T, mine);
  }

  async function finishBooking(T: TalkState, mine: number, said = ''): Promise<void> {
    const errs = validateBooking(T.values, T.form.fields);
    const bad = Object.keys(errs)[0];
    if (bad) return askKey(T, questionOfField(bad), errs[bad]);
    const final: Values = { ...T.values, carriers: deriveCarriers(T.values, T.lane.data) };
    if (isContract(val(T, 'sourcingMode')) && !final.carriers) {
      T.lane = { key: '', data: null };
      return proceed(T, mine);
    }
    T.phase = 'review';
    T.current = null;
    T.sub = null;
    rerender();
    const replaceId = T.replaceId ?? undefined;
    T.replaceId = null;
    const lead = [said, ...T.notes.splice(0)].filter(Boolean).join(' ');
    const res = await guide.submitBooking(outValues(final, T.form.fields), { kind: 'act', talk: T.id, act: 'edit' }, mine, { replaceId, lead });
    if (stale(T, mine) || res.kind === 'stale') return;
    if (res.kind === 'card' || res.kind === 'missing') {
      T.editing = false;
      return rerender();
    }
    if (res.kind === 'form') {
      T.phase = 'asking';
      T.lane = { key: '', data: null };
      return proceed(T, mine);
    }
    if (res.kind === 'refused') {
      const [k, words] = Object.entries(res.fields)[0] ?? ['', res.error];
      const key = k ? questionOfField(k) : 'details';
      T.phase = 'asking';
      if (key === 'contracts') T.lane = { key: '', data: null };
      if (key === 'details' || !fieldOf(T, key)) {
        T.current = null;
        T.sub = 'edit';
        tell({ text: "Let's change something and try again.", chips: editChoices(T) });
        return rerender();
      }
      return askKey(T, key, words);
    }
    T.phase = 'asking';
    tell({ text: 'Shall I try again?', chips: [actChip(T, 'Try again', 'submit'), actChip(T, 'Change something', 'edit')] });
  }

  async function finishForm(T: TalkState, mine: number): Promise<void> {
    const values: Record<string, string> = {};
    for (const f of T.form.fields) {
      const v = (T.values[f.key] ?? '').trim();
      if (v) values[f.key] = v;
    }
    const action = T.form.guideAction;
    if (T.form.guided === 'action' && action) {
      const ids = action.withFiles ? env.files.ids() : [];
      T.phase = 'review';
      T.current = null;
      rerender();
      const res = await guide.submitAction(action, values, mine, ids);
      if (stale(T, mine) || res.kind === 'stale') return;
      if (ids.length && (res.kind === 'card' || res.kind === 'refused')) env.files.clear();
      if (res.kind === 'card') return rerender();
      if (res.kind === 'refused') {
        const [k, words] = Object.entries(res.fields)[0] ?? ['', res.error];
        if (k && fieldOf(T, k)) {
          T.phase = 'asking';
          return askKey(T, k, words);
        }
      }
      T.phase = 'asking';
      tell({ text: 'Shall I try again?', chips: [actChip(T, 'Try again', 'submit'), MENU_CHIP] });
      return;
    }
    // The AI's own form: the answers go to it as "Label: value" lines; the bubble is not repeated in the chat.
    const lines = T.form.fields
      .filter((f) => values[f.key])
      .map((f) => `${f.label}: ${values[f.key]}${f.unit ? ' ' + f.unit : ''}`)
      .join('\n');
    tRef.current = null;
    rerender();
    await chat.send(lines, [], undefined, { hidden: true });
  }

  // ---------- answers ----------

  function apply(T: TalkState, key: string, p: Extract<Parsed, { ok: true }>) {
    if (p.partial) {
      T.partial = { ...T.partial, [key]: p.partial };
      return;
    }
    let v = T.values;
    for (const [k, x] of Object.entries(p.sets)) v = applyChange(v, k, x);
    if (isBooking(T) && key === 'sourcingMode' && isBroadcast(v.sourcingMode ?? '')) v = { ...v, contracts: '' };
    T.values = v;
    T.partial = { ...T.partial, [key]: {} };
    T.skipped = T.skipped.filter((k) => k !== key);
    unsuggest(T, [...Object.keys(p.sets), key]);
    if (key === 'truckType') {
      T.confirmed = truckKey(T.values);
      T.help = false;
      snapshot(T, val(T, 'truckType'));
    }
  }

  async function answerKey(T: TalkState, mine: number, key: string, text: string, tapped: boolean): Promise<void> {
    const p = parseAnswer(T, key, text, tapped);
    if (!p.ok) return reject(T, key, p, text);
    const before = keysOf(key).map((k) => val(T, k)).join('');
    if (T.phase === 'review') T.editing = true;
    apply(T, key, p);
    if (p.partial) return askKey(T, key);
    const changed = before !== '' && T.current !== key;
    const lead = changed
      ? `Okay, I've changed ${WHAT[key] ?? lower(fieldOf(T, key)?.label ?? 'that')} to ${/^(Today|Tomorrow)$/.test(p.label) ? p.label.toLowerCase() : p.label}.`
      : ack(T, key, p.label, false);
    if (T.adding === key) return elseStep(T);
    await proceed(T, mine, lead);
  }

  /** "Anything else?": typed words are read as no, a field name or a value (see say). */
  function elseStep(T: TalkState) {
    T.adding = null;
    T.current = null;
    T.sub = 'else';
    tell(anythingElse(T));
    rerender();
  }

  /** A hint or picker for a key was shown: it is the open question now (also when tapped from an older message). */
  function focus(T: TalkState, key: string) {
    T.current = key;
    T.sub = null;
    T.phase = 'asking';
    if (T.trail[T.trail.length - 1] !== key) T.trail.push(key);
    rerender();
  }

  function reject(T: TalkState, key: string, p: Exclude<Parsed, { ok: true }>, text: string) {
    if (p.kind === 'many') {
      askWith(T, key, {
        text: p.message,
        chips: p.choices.map((c) => answerChip(T, key, c.label, c.value, { hint: c.hint, sub: c.sub })),
      });
      return;
    }
    if (p.kind === 'invalid') return askKey(T, key, p.message);
    void text;
    const a = recover(T, key);
    askWith(T, key, { ...a, text: `${NOT_CAUGHT} ${a.text}` });
  }

  async function skipKey(T: TalkState, mine: number, key: string) {
    if (!isOptional(T, key)) {
      const a = recover(T, key);
      return askWith(T, key, { ...a, text: `${isBooking(T) ? NEEDED : NEEDED_GENERIC} ${a.text}` });
    }
    if (key === 'details') T.detailsDone = true;
    else T.skipped = [...new Set([...T.skipped, key])];
    if (T.adding === key) return elseStep(T);
    await proceed(T, mine, 'No problem, I have left that out.');
  }

  function goBack(T: TalkState) {
    const cur = T.current;
    const trail = T.trail.slice();
    if (cur && trail[trail.length - 1] === cur) trail.pop();
    const prev = trail.pop();
    T.trail = trail;
    if (!prev) {
      if (cur) askKey(T, cur, "That's the first question.");
      return;
    }
    askKey(T, prev, 'Sure.');
  }

  function stopTalk(T: TalkState) {
    T.phase = 'ended';
    T.current = null;
    tell({
      text: `Okay, I've stopped. ${isBooking(T) ? 'Nothing was booked.' : 'Nothing was changed.'}`,
      chips: [resumeChip(T, isBooking(T) ? 'Continue booking' : 'Continue'), MENU_CHIP],
    });
    rerender();
  }

  // ---------- repeat and suggestions ----------

  const pickAck = (T: TalkState) => ['Got it.', 'Noted.', 'Perfect.'][T.n++ % 3]!;

  /** A past shipment as a new draft: its route, truck and goods; the next valid day at its usual time. The original is never changed. */
  async function applyTemplate(T: TalkState, mine: number, r: RecentShipment) {
    const { kept, dropped } = cleanPrefill(T.form.fields, r.values);
    const n = nextPickup(r.usualTime ?? T.habits?.usualTime);
    T.values = {
      ...(val(T, 'sourcingMode') ? { sourcingMode: val(T, 'sourcingMode') } : {}),
      ...kept,
      pickupDate: n.date,
      reportingAt: n.reportingAt,
    };
    T.start = 'repeat';
    T.from = r.card?.number ?? r.label;
    T.detailsDone = true;
    T.suggested = [...Object.keys(kept).filter((k) => k !== 'pickup' && k !== 'drop'), 'pickupDate', 'reportingAt'];
    T.wantCarrier = r.carrierId ?? null;
    T.confirmed = '';
    T.picked = null;
    T.trail = [];
    T.help = false;
    T.lane = { key: '', data: null };
    T.av = { key: '', data: null, asked: '' };
    const like = r.card ? `a new booking like ${r.card.number}` : 'a new booking like that one';
    const lost = dropped.length ? ` ${dropped.join(', ')} could not be kept, so I'll ask again.` : '';
    await proceed(T, mine, `Great, ${like}. I suggested ${pickupWords(n.date, n.time).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())} for the pickup.${lost}`);
  }

  /** Typed words while the repeat list is open: the user's shipments matching them. */
  async function searchTemplates(T: TalkState, mine: number, q: string) {
    const slot: Slot = { id: null };
    typing(slot, 'Looking for your shipments…');
    let found: RecentShipment[] | null = null;
    try {
      const r = await api<{ recent: RecentShipment[] }>(`/assistant/guide/booking-templates?${new URLSearchParams({ q })}`);
      found = (r.recent ?? []).filter((x) => x.card);
    } catch {
      found = null;
    }
    if (stale(T, mine)) return dropSlot(slot);
    if (found === null) return askWith(T, 'template', failedAsked(T, "I couldn't search your shipments just now. Shall I try again?"), slot);
    if (found.length === 0) return askKey(T, 'template', `I couldn't find a shipment matching “${q}”.`, slot);
    for (const r of found) T.pool[r.card!.number] = r;
    T.listed = found.map((r) => r.card!.number);
    askKey(T, 'template', `I found ${found.length === 1 ? 'one shipment' : `${found.length} shipments`} for “${q}”.`, slot);
  }

  // ---------- the summary, edited in place ----------

  function editSpec(T: TalkState, key: string): SummaryEdit | null {
    const f = fieldOf(T, key);
    if (T.quick && (key === 'truckType' || key === 'sourcingMode'))
      return { key, label: key === 'truckType' ? 'Truck' : 'Carrier search', kind: 'choice', value: val(T, key), options: (f?.options ?? []).map((o) => ({ label: o, value: o, hint: f?.optionHints?.[o] })) };
    const opts = (list: { label: string; value: string; hint?: string }[]) => list;
    switch (key) {
      case 'pickup':
      case 'drop':
        return { key, label: f?.label ?? key, kind: 'choice', value: val(T, key), options: opts(choicesFor(T, key).map((c) => ({ label: c.label, value: c.value }))) };
      case 'pickupDate':
        // The summary shows one pickup line (day and time): one editor changes both.
        return {
          key,
          label: 'Pickup time',
          kind: 'datetime',
          value: val(T, 'reportingAt') || `${val(T, 'pickupDate')}T09:00`,
          min: `${istDate(0)}T00:00`,
          max: `${istDate(MAX_DAYS_AHEAD)}T23:59`,
        };
      case 'reportingAt':
        return { key, label: 'Reporting time', kind: 'time', value: val(T, 'reportingAt').slice(11, 16) };
      case 'expectedDeliveryAt':
        // The value is empty while the suggestion stands; the card's own line fills the editor then.
        return { key, label: 'Expected delivery', kind: 'datetime', value: val(T, key), min: val(T, 'reportingAt') || `${istDate(0)}T00:00` };
      case 'truckType': {
        const list = suggestedTrucks(T).map((t) => ({ label: t.truckType, value: t.truckType, hint: t.capacity ?? undefined }));
        return list.length ? { key, label: 'Truck', kind: 'choice', value: val(T, key), options: list } : null;
      }
      case 'bodyType':
        return f?.options?.length ? { key, label: 'Body type', kind: 'choice', value: val(T, key), options: [{ label: 'Any', value: '' }, ...f.options.map((o) => ({ label: o, value: o }))] } : null;
      case 'material':
        return {
          key,
          label: 'Material',
          kind: 'goods',
          value: val(T, 'material'),
          second: val(T, 'packageQty'),
          third: val(T, 'packageUnit'),
          options: (f?.options ?? []).map((o) => ({ label: o, value: o })),
          unitOptions: fieldOf(T, 'packageUnit')?.options ?? [],
        };
      case 'weight':
        return { key, label: 'Weight', kind: 'weight', value: val(T, 'weight'), second: val(T, 'weightUnit'), unitOptions: fieldOf(T, 'weightUnit')?.options ?? [] };
      case 'budget':
        return f ? { key, label: 'Budget (₹)', kind: 'number', value: val(T, key) } : null;
      case 'contracts': {
        if (modeOf(T) !== 'CONTRACT' || !T.lane.data?.carriers.length) return null;
        return {
          key,
          label: 'Contract carriers',
          kind: 'carriers',
          value: contractIds(T.values).join(','),
          options: T.lane.data.carriers.map((c) => ({ label: c.name, value: c.id, hint: rupees(c.rate) })),
        };
      }
      default:
        return f && f.kind === 'text' ? { key, label: f.label, kind: 'text', value: val(T, key) } : null;
    }
  }

  /** Checks one change from the card; the reason when it is refused. */
  function checkEdit(T: TalkState, key: string, next: Values): string | null {
    if (key === 'truckType' && !suggestedTrucks(T).some((t) => t.truckType === next.truckType)) return 'Choose one of the trucks offered on this route.';
    if (key === 'contracts') {
      const ids = contractIds(next);
      if (!ids.length) return 'Choose the carrier to offer it to.';
      if (ids.length > 1) return 'Choose one carrier: a contract enquiry goes to one carrier only.';
      if (!ids.every((id) => T.lane.data?.carriers.some((c) => c.id === id))) return 'Choose carriers with a rate for this route, truck and date.';
      return null;
    }
    const keys = key === 'pickup' || key === 'drop' ? ['pickup', 'drop'] : key === 'pickupDate' ? ['pickupDate', 'reportingAt'] : [...(LINE_COVERS[key] ?? [key])];
    const errs = validateBooking(next, T.form.fields, keys);
    const first = Object.values(errs)[0];
    if (first) return first;
    if (key === 'material' && !(next.material ?? '').trim()) return 'Enter the material.';
    return null;
  }

  async function saveEdit(messageId: string, key: string, value: string, second?: string, third?: string): Promise<string | null> {
    const T = tRef.current;
    if (!T || !isBooking(T) || T.phase !== 'review') return 'This booking has moved on. Use the latest summary.';
    let next: Values = { ...T.values };
    const v = value.trim();
    if (key === 'reportingAt') next.reportingAt = /^\d{2}:\d{2}$/.test(v) ? `${val(T, 'pickupDate')}T${v}` : '';
    else if (key === 'pickupDate' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) next = { ...applyChange(next, 'pickupDate', v.slice(0, 10)), reportingAt: v };
    else if (key === 'pickupDate') next = applyChange(next, 'pickupDate', v);
    else if (key === 'material') next = { ...next, material: v, packageQty: (second ?? '').trim(), packageUnit: (third ?? '').trim() };
    else if (key === 'weight') next = { ...next, weight: v, weightUnit: (second ?? '').trim() };
    else if (key === 'contracts') next = withContracts(next, v.split(',').filter(Boolean));
    else next = { ...next, [key]: v };
    if (T.quick) {
      const touched = Object.keys(next).filter((k) => (next[k] ?? '') !== (T.values[k] ?? ''));
      if (!touched.length) return null;
      const wrong = Object.values(validateBooking(next, T.form.fields, touched.includes('pickup') ? [...touched, 'drop'] : touched))[0];
      if (wrong) return wrong;
      let why: string | null = null;
      const ran = await withBusy(async (mine) => {
        why = await changeQuick(T, mine, next, messageId);
      });
      return ran ? why : 'One moment, I am still working on the last step.';
    }
    const bad = checkEdit(T, key, key === 'pickupDate' && !next.reportingAt ? { ...next, reportingAt: val(T, 'reportingAt') } : next);
    if (bad) return bad;
    if (key === 'pickupDate' && !next.reportingAt && val(T, 'reportingAt')) return 'That reporting time has passed on that day. Change the reporting time too.';
    const ran = await withBusy(async (mine) => {
      T.values = next;
      unsuggest(T, [key, ...(LINE_COVERS[key] ?? [])]);
      if (key === 'pickupDate' || key === 'reportingAt') unsuggest(T, ['pickupDate', 'reportingAt']);
      T.editing = true;
      T.phase = 'asking';
      T.replaceId = messageId;
      patchMessage(messageId, { status: 'streaming', pendingLabel: 'Updating your booking…', content: '', action: undefined });
      await proceed(T, mine);
      // A change that needs a new answer (a truck no longer offered) asks it in the chat; the old summary goes.
      if (T.replaceId === messageId) {
        patchMessage(messageId, { hidden: true, status: 'done', pendingLabel: undefined });
        T.replaceId = null;
      }
    });
    return ran ? null : 'One moment, I am still working on the last step.';
  }

  /** The summary card of the open booking, editable in place; null for any other card. */
  function editorFor(m: ChatMessage): BookingEditor | null {
    const T = tRef.current;
    if (!T || !isBooking(T) || T.phase !== 'review' || !m.action || m.action.kind !== 'CREATE_BOOKING' || m.action.status !== 'PENDING') return null;
    if (m.changeIntent?.kind !== 'act' || m.changeIntent.talk !== T.id) return null;
    const keyOf = (label: string) => (T.quick && label === 'Carrier search' ? 'sourcingMode' : (LINE_KEYS[label] ?? null));
    return {
      rowFor: (label) => {
        const key = keyOf(label);
        const spec = key ? editSpec(T, key) : null;
        if (spec?.key !== 'expectedDeliveryAt' || spec.value) return spec;
        const shown = m.action?.lines.find((l) => l.label === label)?.value ?? '';
        return { ...spec, value: shown.slice(0, 16).replace(' ', 'T') };
      },
      suggested: (label) => {
        const key = keyOf(label);
        if (!key) return false;
        if (T.quick) return (label === 'Packages' ? ['packageQty', 'packageUnit'] : [key]).some((k) => T.suggested.includes(k));
        return [key, ...(LINE_COVERS[key] ?? [])].some((k) => T.suggested.includes(k));
      },
      extras: EXTRA_KEYS.filter((k) => !val(T, k)).map((k) => editSpec(T, k)).filter((x): x is SummaryEdit => !!x),
      save: (key, value, second, third) => saveEdit(m.id, key, value, second, third),
      onUnticked: (ids) => {
        if (T.quick) T.quick.off = ids;
      },
    };
  }

  /** Contract or Broadcast from the card's own button: the one-step booking stays editable; any other card is switched by the server. */
  const switchMode = async (actionId: string, mode: 'BROADCAST' | 'CONTRACT'): Promise<string | void> => {
    const T = tRef.current;
    const label = T ? fieldOf(T, 'sourcingMode')?.options?.find((o) => (mode === 'CONTRACT' ? isContract(o) : isBroadcast(o))) : undefined;
    if (!T?.quick || T.quick.card?.actionId !== actionId || !label) return chat.switchAction(actionId, mode);
    return (await saveEdit(T.quick.card.messageId, 'sourcingMode', label)) ?? undefined;
  };

  // ---------- a place that is not in the list ----------

  /** A saved address is a choice of the booking's place lists from now on (pickup, drop or both by its kind), shown first. */
  function addPlace(T: TalkState, label: string, kind: string) {
    const sides = kind === 'BOTH' ? ['pickup', 'drop'] : [kind === 'PICKUP' ? 'pickup' : 'drop'];
    T.form = {
      ...T.form,
      fields: T.form.fields.map((f) =>
        sides.includes(f.key)
          ? {
              ...f,
              options: f.options?.includes(label) ? f.options : [...(f.options ?? []), label],
              recentOptions: [label, ...(f.recentOptions ?? []).filter((o) => o !== label)].slice(0, 3),
            }
          : f,
      ),
    };
  }

  /** The place search box: the typed name or city, looked up in the company's saved addresses. One match is the answer; several are offered. */
  async function findPlace(T: TalkState, mine: number, arg: string) {
    const [key = '', typed = ''] = arg.split(PLACE_SEP);
    if (key !== 'pickup' && key !== 'drop') return;
    const q = typed.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!q) return askKey(T, key);
    const slot: Slot = { id: null };
    typing(slot, 'Looking for that place…');
    let rows: Address[] | null = null;
    try {
      rows = (await api<{ addresses: Address[] }>('/addresses')).addresses;
    } catch {
      rows = null;
    }
    if (stale(T, mine)) return dropSlot(slot);
    if (rows === null) {
      emit(slot, assistantMsg({ text: "I couldn't look that up just now.", chips: [actChip(T, 'Try again', 'otherPlace', key)] }, null));
      return rerender();
    }
    const side = key === 'pickup' ? 'PICKUP' : 'DROP';
    const label = (a: Address) => `${a.name}, ${a.city}`;
    const hits = rows.filter((a) => a.isActive && (a.kind === 'BOTH' || a.kind === side) && `${a.name} ${a.city}`.toLowerCase().includes(q));
    const other = val(T, key === 'pickup' ? 'drop' : 'pickup');
    const usable = hits.filter((a) => label(a) !== other);
    // Also when the place typed is the other end but is saved as pickup only or drop only.
    const isOther = rows.some((a) => label(a) === other && (a.name.toLowerCase().includes(q) || label(a).toLowerCase() === q));
    if (!usable.length && (hits.length || isOther)) return askKey(T, key, `That is already your ${key === 'pickup' ? 'drop' : 'pickup'}.`, slot);
    for (const a of usable) addPlace(T, label(a), a.kind);
    if (usable.length === 1) {
      dropSlot(slot);
      return answerKey(T, mine, key, label(usable[0]!), true);
    }
    const add = actChip(T, 'Add as a new address', 'newAddress', `${key}${PLACE_SEP}${typed.trim()}`);
    if (usable.length === 0)
      emit(slot, assistantMsg({ text: `No saved address matches “${typed.trim()}”.`, chips: [add, actChip(T, 'Try another name', 'otherPlace', key)], visible: 2 }, null));
    else {
      const shown = usable.slice(0, 6).map((a) => answerChip(T, key, label(a), label(a), { sub: a.line1 }));
      emit(slot, assistantMsg({ text: `I found ${usable.length} places. Which one?`, chips: [...shown, add], visible: shown.length + 1 }, null));
    }
    return rerender();
  }

  // ---------- acts of the open conversation ----------

  async function act(T: TalkState, mine: number, intent: Extract<GuideIntent, { kind: 'act' }>) {
    const arg = intent.arg ?? '';
    switch (intent.act) {
      case 'helpMethod':
        return askWith(T, 'sourcingMode', recover(T, 'sourcingMode'));
      case 'repeat': {
        const r = T.recent[Number(arg)];
        if (!r) return;
        return applyTemplate(T, mine, r);
      }
      case 'repeatList':
        return tell({
          text: 'Which shipment would you like to repeat?',
          chips: [...T.recent.map((r, i) => (r.card ? templateChip(T, r) : actChip(T, `Repeat: ${r.label}`, 'repeat', String(i)))), MENU_CHIP],
        });
      case 'start':
        T.start = arg === 'repeat' ? 'repeat' : 'new';
        // The optional details are in the summary: no extra question on the fast paths.
        T.detailsDone = true;
        return proceed(T, mine, T.start === 'new' ? 'Sure, a new one.' : '');
      case 'useTemplate': {
        const r = T.pool[arg];
        if (!r) return;
        return applyTemplate(T, mine, r);
      }
      case 'useGoods': {
        const g = T.habits?.goods[Number(arg)];
        if (!g) return;
        const { kept } = cleanPrefill(T.form.fields, g.values);
        T.values = { ...T.values, ...kept };
        T.whatDone = true;
        T.suggested = [...new Set([...T.suggested, ...['packageQty', 'weight'].filter((k) => kept[k])])];
        return proceed(T, mine, pickAck(T));
      }
      case 'useRoutePast':
        return useRoutePast(T, mine, Number(arg));
      case 'routeElse':
        return proceed(T, mine, 'Okay.');
      case 'otherPlace':
        // "Try another name": the question again, with its search box.
        return askKey(T, arg);
      case 'findPlace':
        return findPlace(T, mine, arg);
      case 'newAddress': {
        const [key = '', name = ''] = arg.split(PLACE_SEP);
        if (key !== 'pickup' && key !== 'drop') return;
        focus(T, key);
        return tell({ text: 'New address', chips: [], newAddress: { key, talk: T.id, name } });
      }
      case 'placeAdded': {
        const [key = '', name = '', city = ''] = arg.split(PLACE_SEP);
        if (key !== 'pickup' && key !== 'drop') return;
        const label = `${name}, ${city}`;
        addPlace(T, label, key === 'pickup' ? 'PICKUP' : 'DROP');
        return answerKey(T, mine, key, label, true);
      }
      case 'whatElse':
        T.whatDone = true;
        return proceed(T, mine, 'Okay.');
      case 'useRoute': {
        const r = T.habits?.routes[Number(arg)];
        if (!r) return;
        const { kept } = cleanPrefill(T.form.fields, { ...r.values, ...(r.truckType && !val(T, 'truckType') ? { truckType: r.truckType } : {}) });
        T.values = { ...T.values, ...kept };
        T.whereDone = true;
        if (kept.truckType) T.suggested = [...new Set([...T.suggested, 'truckType'])];
        T.wantCarrier = r.carrierId ?? null;
        return proceed(T, mine, pickAck(T));
      }
      case 'whereElse':
        T.whereDone = true;
        return proceed(T, mine, 'Okay.');
      case 'when': {
        const day = arg.slice(0, 10);
        T.values = applyChange(applyChange(T.values, 'pickupDate', day), 'reportingAt', arg);
        unsuggest(T, ['pickupDate', 'reportingAt']);
        return proceed(T, mine, `${pickupWords(day, arg.slice(11, 16))} works.`);
      }
      case 'recent': {
        const key = arg as 'pickup' | 'drop';
        const recent = fieldOf(T, key)?.recentOptions ?? [];
        const all = choicesFor(T, key);
        const list = recent.length ? all.filter((c) => recent.includes(c.value)) : all;
        return askWith(T, key, {
          text: recent.length ? 'Here are your recent places.' : 'You have no recent places yet. Here are your saved ones.',
          chips: list.map((c) => answerChip(T, key, c.label, c.value)),
        });
      }
      case 'saved': {
        const key = arg as 'pickup' | 'drop';
        return askWith(T, key, { text: 'Here are your saved places.', chips: placeChips(T, key) });
      }
      case 'showTrucks':
        return askKey(T, 'truckType');
      case 'helpTruck':
        T.help = true;
        return proceed(T, mine, "Sure, I'll look for trucks that fit.");
      case 'pickDate':
        focus(T, arg);
        return tell(pickerAsked(T, arg, 'date'));
      case 'pickTime': {
        const day = (fieldOf(T, arg)?.kind === 'datetime' ? T.partial[arg]?.date : undefined) || (arg === 'reportingAt' ? val(T, 'pickupDate') : undefined) || undefined;
        focus(T, arg);
        return tell(pickerAsked(T, arg, fieldOf(T, arg)?.kind === 'datetime' && !day ? 'datetime' : 'time', day));
      }
      case 'typeWeight':
        focus(T, 'weight');
        return tell({ text: 'Go ahead and type the weight, like 12 tonnes or 8000 kg.', chips: [] });
      case 'tryBroadcast':
      case 'tryContract': {
        const want = intent.act === 'tryBroadcast' ? 'BROADCAST' : 'CONTRACT';
        const label = choicesFor(T, 'sourcingMode').find((c) => (want === 'CONTRACT' ? isContract(c.value) : isBroadcast(c.value)))?.value;
        if (!label) return;
        T.values = { ...T.values, sourcingMode: label, contracts: '' };
        T.lane = { key: '', data: null };
        if (T.phase === 'review') T.editing = true;
        return proceed(T, mine, want === 'BROADCAST' ? "Okay, let's ask carriers to quote instead." : "Okay, let's use your contract rates instead.");
      }
      case 'nextDay': {
        const d = val(T, 'pickupDate');
        if (!d) return;
        T.values = applyChange(T.values, 'pickupDate', plusDays(d, 1));
        return proceed(T, mine, 'Okay, trying the next day.');
      }
      case 'changeRoute':
        T.values = { ...T.values, pickup: '', drop: '', truckType: '', contracts: '' };
        T.confirmed = '';
        T.picked = null;
        T.av = { key: '', data: null, asked: '' };
        return proceed(T, mine, "Sure, let's pick the route again.");
      case 'again':
        void againKey(T, arg);
        return;
      case 'enterDetails':
        T.sub = 'else';
        return tell(addDetailsQuestion(T, false));
      case 'enterDetails2':
        T.sub = 'else';
        return tell(addDetailsQuestion(T, true));
      case 'add':
        T.adding = arg;
        return askKey(T, arg);
      case 'review':
        T.detailsDone = true;
        T.adding = null;
        T.sub = null;
        return proceed(T, mine, 'Okay.');
      case 'edit':
        if (T.quick) {
          T.current = null;
          T.sub = 'edit';
          tell({ text: 'Sure. What would you like to change?', chips: quickEditChoices(T) });
          return rerender();
        }
        T.editing = true;
        T.current = null;
        T.sub = 'edit';
        tell({ text: 'What would you like to change?', chips: editChoices(T) });
        return rerender();
      case 'retry':
      case 'submit':
        T.phase = 'asking';
        return proceed(T, mine);
      default:
    }
  }

  /** Can this question be asked in this talk? */
  const canAsk = (T: TalkState, key: string): boolean =>
    isBooking(T) ? (key === 'contracts' ? isContract(val(T, 'sourcingMode')) : key === 'truckType' || !!fieldOf(T, key)) : !!fieldOf(T, key);

  function againKey(T: TalkState, key: string): boolean {
    if (!canAsk(T, key)) return false;
    if (key === 'pickup' || key === 'drop' || key === 'truckType') T.help = false;
    askKey(T, key, 'Sure.');
    return true;
  }

  /** A named field with or without its new value: the value is applied when it parses, else the question is asked. */
  async function aim(T: TalkState, key: string, value: string | undefined, adding: boolean): Promise<void> {
    if (adding && isOptional(T, key)) T.adding = key;
    if (!value) {
      againKey(T, key);
      return;
    }
    if (!(await withBusy((mine) => answerKey(T, mine, key, value, false)))) againKey(T, key);
  }

  // ---------- entry points ----------

  /** A tapped choice of the open conversation. `said` is the words of the chip, shown as the user's bubble. */
  const run = async (intent: GuideIntent, said: string): Promise<void> => {
    const T = tRef.current;
    if (!T || T.phase === 'done' || !('talk' in intent) || intent.talk !== T.id) return;
    await withBusy(async (mine) => {
      appendLocal([userMsg(said)]);
      switch (intent.kind) {
        case 'answer':
          return answerKey(T, mine, intent.key, intent.value, true);
        case 'skip':
          return skipKey(T, mine, intent.key);
        case 'again':
          void againKey(T, intent.key);
          return;
        case 'recover':
          return askWith(T, intent.key, recover(T, intent.key));
        case 'stop':
          return stopTalk(T);
        case 'resume':
          T.phase = 'asking';
          return proceed(T, mine, 'Okay, back to it.');
        case 'act':
          return act(T, mine, intent);
        default:
      }
    });
  };

  /**
   * Typed or spoken text while a question is open. 'handled': the conversation took it. 'ai': a question or a long
   * sentence that is not an answer (the AI gets it, and its reply offers to continue). 'free': nothing is open.
   */
  const say = async (text: string, source?: 'voice'): Promise<'handled' | 'ai' | 'free'> => {
    const T = tRef.current;
    const t = text.trim();
    if (!T || T.phase === 'ended' || T.phase === 'done' || !t) return 'free';
    const user = () => appendLocal([userMsg(t, source ? { source } : {})]);
    if (T.quick && T.current === null) return sayQuick(T, t, user);
    const key = T.current;
    // The review card is open: only "change ..." belongs to the conversation.
    if (key === null) {
      const ct = changeTarget(t);
      if (T.sub) {
        const named = ct ?? bareTarget(t);
        if (named && canAsk(T, named.key)) {
          user();
          await aim(T, named.key, named.value, T.sub === 'else');
          return 'handled';
        }
        if (isDone(t) || isNo(t)) {
          user();
          if (T.sub === 'else') {
            await withBusy((mine) => {
              T.detailsDone = true;
              T.sub = null;
              return proceed(T, mine, 'Okay.');
            });
          } else {
            T.sub = null;
            tell({ text: 'Okay, nothing changed. Confirm the booking above when you are ready.', chips: [] });
            rerender();
          }
          return 'handled';
        }
      }
      if (!ct || !canAsk(T, ct.key) || !isBooking(T)) return 'free';
      user();
      await aim(T, ct.key, ct.value, false);
      return 'handled';
    }
    if (isGreeting(t)) {
      user();
      const doing = isBooking(T) ? 'booking your shipment' : lower(T.form.title);
      askKey(T, key, `${greetBack(t)}! We were in the middle of ${doing}.`);
      return 'handled';
    }
    if (isStop(t)) {
      user();
      stopTalk(T);
      return 'handled';
    }
    if (isBack(t)) {
      user();
      goBack(T);
      return 'handled';
    }
    const ct = changeTarget(t);
    if (ct && canAsk(T, ct.key)) {
      user();
      await aim(T, ct.key, ct.value, false);
      return 'handled';
    }
    // The fast-booking steps read typed words their own way.
    if (key === 'start') {
      const want = /\b(repeat|again|same|previous|last|old)\b/i.test(t) ? 'repeat' : /\b(new|create|fresh|different)\b/i.test(t) ? 'new' : null;
      if (want) {
        user();
        await withBusy((mine) => act(T, mine, { kind: 'act', talk: T.id, act: 'start', arg: want }));
        return 'handled';
      }
    }
    if (key === 'template' && !isUnsure(t) && !isSkip(t) && !isNo(t)) {
      if (/^(new|create)\b/i.test(t)) {
        user();
        await withBusy((mine) => act(T, mine, { kind: 'act', talk: T.id, act: 'start', arg: 'new' }));
        return 'handled';
      }
      if (looksLikeQuestion(t) && t.length > 40) return 'ai';
      user();
      await withBusy((mine) => searchTemplates(T, mine, t));
      return 'handled';
    }
    if (key === 'route' && !isUnsure(t) && !isSkip(t) && !isNo(t) && !looksLikeQuestion(t)) {
      user();
      await withBusy((mine) => answerKey(T, mine, 'material', t, false));
      return 'handled';
    }
    if (key === 'route' && !isUnsure(t) && !isSkip(t) && !isNo(t) && !looksLikeQuestion(t)) {
      user();
      await withBusy((mine) => answerKey(T, mine, 'material', t, false));
      return 'handled';
    }
    if ((key === 'what' || key === 'where') && !isUnsure(t) && !isSkip(t) && !isNo(t) && !looksLikeQuestion(t)) {
      user();
      if (key === 'what') T.whatDone = true;
      else T.whereDone = true;
      await withBusy((mine) => answerKey(T, mine, key === 'what' ? 'material' : 'pickup', t, false));
      return 'handled';
    }
    // At the optional details a field name asks that field, and "that's all" moves on.
    if (key === 'details') {
      const bt = bareTarget(t);
      if (bt && canAsk(T, bt.key) && isOptional(T, bt.key) && bt.key !== 'details') {
        user();
        await aim(T, bt.key, bt.value, true);
        return 'handled';
      }
      if (isDone(t)) {
        user();
        await withBusy((mine) => skipKey(T, mine, key));
        return 'handled';
      }
    }
    // "What does broadcast mean?" names a choice but asks about it: the AI answers, the question stays open.
    if (asksAbout(t)) return 'ai';
    // A word that is itself an option ("No" on a yes/no question) is an answer first.
    const first = isSkip(t) || isNo(t) ? parseAnswer(T, key, t, false) : null;
    if (first && first.ok && !first.free) {
      user();
      await withBusy((mine) => answerKey(T, mine, key, t, false));
      return 'handled';
    }
    if (isSkip(t)) {
      user();
      await withBusy((mine) => skipKey(T, mine, key));
      return 'handled';
    }
    if (isUnsure(t)) {
      user();
      askWith(T, key, recover(T, key));
      return 'handled';
    }
    if (isNo(t)) {
      user();
      if (isOptional(T, key)) await withBusy((mine) => skipKey(T, mine, key));
      else askWith(T, key, recover(T, key));
      return 'handled';
    }
    const p = parseAnswer(T, key, t, false);
    if (!p.ok && p.kind === 'none' && looksLikeQuestion(t)) return 'ai';
    // A typed place the list does not hold: look it up in all saved addresses (one match answers, several are offered, none offers Add as a new address).
    if (!p.ok && p.kind === 'none' && isBooking(T) && (key === 'pickup' || key === 'drop')) {
      user();
      await withBusy((mine) => findPlace(T, mine, `${key}${PLACE_SEP}${t}`));
      return 'handled';
    }
    user();
    await withBusy((mine) => answerKey(T, mine, key, t, false));
    return 'handled';
  };

  /** Starts the booking: the form and recent shipments from the API, then the first question. */
  const startBooking = async (intent: Extract<GuideIntent, { kind: 'book' }>, said: string): Promise<void> => {
    await withBusy(async (mine) => {
      const slot: Slot = { id: null };
      appendLocal([userMsg(said)]);
      typing(slot);
      try {
        let res: BookingFormRes;
        try {
          res = await api<BookingFormRes>('/assistant/guide/booking-form');
        } catch (e) {
          if (missingRoute(e)) {
            console.warn('assistant: /assistant/guide/booking-form is missing on the API; restart or redeploy the backend.');
            if (epochRef.current === mine) emit(slot, { ...assistantMsg({ text: BOOK_FALLBACK.content, chips: [] }, null), guide: BOOK_FALLBACK.guide });
            return;
          }
          throw e;
        }
        if (epochRef.current !== mine) return;
        const { form, recent, suggestions } = res;
        if (!form.fields.find((f) => f.key === 'pickup')?.options?.length) {
          emit(slot, assistantMsg({
            text: 'I book from your saved addresses, so please save your addresses first. Then we can start.',
            chips: [{ kind: 'link', label: 'Add addresses', value: 'Add addresses', href: '/masters?tab=addresses', primary: true }, MENU_CHIP],
          }, null));
          return;
        }
        // A repeat copies the route, truck, material, unit and weight: never the date, time or quantity.
        const T = newTalk(`talk-${++talkSeq}`, 'booking', form, mine, {}, recent ?? [], suggestions ?? null);
        const usual = suggestions?.usualTime;
        // A repeat fills the form: the shipment it was started from, or the latest one ("repeat my last shipment").
        const { kept } = cleanPrefill(form.fields, Object.fromEntries(Object.entries(intent.prefill ?? {}).filter(([k]) => k !== 'sourcingMode')));
        const draft = intent.label
          ? fillFrom({ label: intent.label, values: kept }, form.fields, usual)
          : intent.start === 'repeat' && T.recent[0]
            ? fillFrom(T.recent[0], form.fields, usual)
            : Object.fromEntries(Object.entries(kept).filter(([k]) => QUICK_KEYS.includes(k)));
        T.quick = newQuickState(res.slots ?? [], null);
        T.values = { ...T.values, ...draft };
        // "Book a contract shipment": the method the user named, as the form's own choice.
        const said = intent.prefill?.sourcingMode;
        if (!intent.label && typeof said === 'string' && !T.values.sourcingMode) {
          const want = said.toLowerCase() === 'broadcast' ? isBroadcast : isContract;
          const label = choicesFor(T, 'sourcingMode').find((c) => want(c.value))?.value;
          if (label) {
            T.values = { ...T.values, sourcingMode: label };
            T.quick.own = ['sourcingMode'];
          }
        }
        // A booking filled from a past shipment has its route already: the route's suggestions are not offered again.
        T.quick.route.sig = routeSig(T.values);
        if (nextQuickKey(T)) T.quick.route.sig = '';
        tRef.current = T;
        const lead = intent.label || (intent.start === 'repeat' && T.recent.length > 0)
          ? 'I filled this in from that shipment. Here is the booking.'
          : intent.start === 'repeat' && T.recent.length === 0
            ? "You haven't booked a shipment I can repeat yet, so let's create a new one."
            : '';
        await proceed(T, mine, lead, slot);
      } catch {
        if (epochRef.current !== mine) return;
        emit(slot, assistantMsg({ text: "I couldn't start the booking just now. Shall we try again?", chips: [{ kind: 'option', label: 'Try again', value: 'Try again', intent: { kind: 'book' } }, MENU_CHIP] }, null));
      }
    });
  };

  /** A form a reply brought (a carrier action, or the AI asking for details): asked one question at a time. */
  const startForm = (form: AssistantForm, messageId: string): void => {
    const mine = epochRef.current;
    if (isQuickForm(form)) return void startAiQuick(form, messageId, mine);
    startGenericForm(form, messageId, mine);
  };

  /** Asks the first question of a talk, again and again until the chat is free (a reply may still be streaming). */
  const kickOff = (T: TalkState, mine: number): void => {
    void (async () => {
      for (let i = 0; i < 150; i++) {
        if (epochRef.current !== mine || tRef.current !== T) return;
        if (await withBusy((m) => proceed(T, m))) return;
        await new Promise((r) => setTimeout(r, 200));
      }
    })();
  };

  const startGenericForm = (form: AssistantForm, messageId: string, mine: number): void => {
    const values: Values = {};
    for (const f of form.fields) {
      const v = Array.isArray(f.value) ? f.value.join(', ') : f.value === undefined || f.value === null ? '' : String(f.value);
      if (v && (f.kind === 'multi' || f.kind === 'text' || f.kind === 'choice' || formValueOk(f, v))) values[f.key] = v;
    }
    const T = newTalk(`talk-${++talkSeq}`, 'form', form, mine, values);
    tRef.current = T;
    patchMessage(messageId, { form: undefined, suggestions: undefined, ...(form.intro ? { content: form.intro } : {}) });
    kickOff(T, mine);
  };

  /** The AI needs booking details: the same questions as the short booking, filled with what it knows and what was already typed. */
  const startAiQuick = async (form: AssistantForm, messageId: string, mine: number): Promise<void> => {
    const open = tRef.current?.quick && tRef.current.phase === 'asking' ? tRef.current : null;
    const typed = open?.values ?? {};
    let res: BookingFormRes | null = null;
    try {
      res = await api<BookingFormRes>('/assistant/guide/booking-form');
    } catch {
      // Without the booking form the AI's own form is asked as it is.
    }
    if (epochRef.current !== mine) return;
    if (!res) return startGenericForm(form, messageId, mine);
    const known: Values = {};
    for (const f of form.fields) {
      const v = f.value === undefined || f.value === null || Array.isArray(f.value) ? '' : String(f.value);
      if (!v || (f.key === 'weightUnit' && f.isDefault && typed.weightUnit)) continue;
      if (f.key !== 'pickupAt') known[f.key] = v;
      else {
        const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? v : res.slots?.find((s) => s.label === v)?.iso;
        if (iso) Object.assign(known, { pickupDate: iso.slice(0, 10), reportingAt: iso });
      }
    }
    const draft = Object.fromEntries(Object.entries({ ...typed, ...known }).filter(([k]) => QUICK_KEYS.includes(k)));
    const T = newTalk(`talk-${++talkSeq}`, 'booking', res.form, mine, draft, res.recent ?? [], res.suggestions ?? null);
    T.quick = newQuickState(res.slots ?? [], form);
    tRef.current = T;
    patchMessage(messageId, { form: undefined, suggestions: undefined, ...(form.intro ? { content: form.intro } : {}) });
    kickOff(T, mine);
  };

  /** Typed text with nothing open (section 4): greetings and "I don't know" get an answer, a menu action said in other words runs. */
  const free = (text: string, last: ChatMessage | undefined, source?: 'voice'): FreeResult => {
    const t = text.trim();
    const menuChips = () => mergeChips({ options: env.menu });
    const firstName = (env.user?.name ?? '').trim().split(/\s+/)[0];
    const reply = (content: string) => {
      appendLocal([userMsg(t, source ? { source } : {}), assistantMsg({ text: content, chips: menuChips() }, null)]);
      return 'handled' as const;
    };
    const replyWith = (content: string, options: GuideOption[]) => {
      appendLocal([userMsg(t, source ? { source } : {}), assistantMsg({ text: content, chips: mergeChips({ options }) }, null)]);
      return 'handled' as const;
    };
    const withMode = (said: string): { prefill?: Record<string, string> } => {
      const m = modeWord(said);
      return m ? { prefill: { sourcingMode: m } } : {};
    };
    if (isGreeting(t)) return reply(`${greetBack(t)}${firstName ? ` ${firstName}` : ''}! What can I help you with today?`);
    if (isHelp(t)) return reply('I can help you ' + (env.carrier ? 'find shipments, assign trucks, update trips and send bills.' : 'book and track shipments, find carriers and look into delays.') + ' What would you like to do?');
    if (isUnsure(t) || isNo(t) || isSkip(t)) return reply("No problem! Just tell me when you're ready, or pick one of these.");
    const option = (re: RegExp) => env.menu.find((o) => re.test(o.label.toLowerCase()));
    const book = option(/^book/);
    // "Repeat my last shipment": a booking that starts with the shipments to repeat (shippers who can book only).
    if (book && wantsRepeat(t)) return { run: { kind: 'book', start: 'repeat', ...withMode(t) }, said: t };
    // "Show my previous shipments": the shipments list (the carrier's trips).
    const past = wantsPastShipments(t) ? option(/^view shipments|^manage trips/) : undefined;
    if (past) return { run: past.intent, said: t };
    // "Book a contract shipment", "new broadcast booking": a booking with the way to find a carrier already said.
    if (book && modeWord(t) && /^(?:(?:i want to|i'd like to|please|lets|let's|can you|can i) )?(?:book|create|new|start)\b/i.test(fixTypos(t)) && t.split(/\s+/).length <= 7)
      return { run: { kind: 'book', ...withMode(t) }, said: t };
    // "Show LR for SH-24408", "download POD", "invoice for SH-1": the shipment's documents, with View and Download.
    const doc = docRequest(t);
    if (doc) return { run: { kind: 'docs', ...(doc.q ? { q: doc.q } : last?.tripId ? { id: last.tripId } : {}), ...(doc.only ? { only: doc.only } : {}) }, said: t };
    const hit = matchMenu(t, env.menu);
    if (hit) return { run: hit.intent.kind === 'book' ? { ...hit.intent, ...withMode(t) } : hit.intent, said: t };
    // "Change the pickup" with no booking open: say so, and offer to start one or open the bookings.
    const ct = changeTarget(t);
    if (ct && !ct.value && book)
      return replyWith("There's no booking open right now. Start a new one, or open your bookings to change one you made.", [book, ...env.menu.filter((o) => o !== book)]);
    if (SHIPMENT_NUMBER_RE.test(t)) return { run: env.carrier ? { kind: 'cSearch', q: t.toUpperCase() } : { kind: 'search', q: t.toUpperCase() }, said: t };
    // An open search takes typed words as the search term, but a question ("what can you help me with?") is for the AI.
    const search = last?.role === 'assistant' && last.status === 'done' && !looksLikeQuestion(t) && !asksAbout(t) ? last.guide?.search : undefined;
    if (search)
      return {
        run: search.target === 'load' ? { kind: 'cSearch', q: t } : search.target === 'shipment' ? { kind: 'search', q: t } : { kind: 'carrierList', q: t },
        said: t,
      };
    return 'ai';
  };

  const T = tRef.current;
  const open = !!T && T.phase === 'asking' && T.current !== null;

  return {
    /** A question is open: typed text may answer it. */
    open,
    /** The id of the conversation that is open (chips of an older one are not live). */
    talkId: T?.id ?? null,
    startBooking,
    startForm,
    run,
    say,
    free,
    /**
     * The next steps under a reply the AI could not give: a way back to the open conversation, then the menu actions
     * the text is about, then the rest of the menu (two show, the others are under More options).
     */
    recoverBlock: (text: string): GuideBlock => {
      const back = T && T.phase === 'asking' && T.current ? resumeChip(T, isBooking(T) ? 'Continue booking' : 'Continue') : null;
      const about = topicsOf(text, env.menu);
      const rest = env.menu.filter((o) => !about.includes(o));
      return { chips: [...(back ? [back] : []), ...mergeChips({ options: [...about, ...rest] })] };
    },
    /** A chip that goes back to the open conversation (offered under an AI reply). */
    continueChip: (): GuideChip | null => (T && T.phase === 'asking' && T.current ? resumeChip(T, isBooking(T) ? 'Continue booking' : 'Continue') : null),
    /** True when the chip or intent belongs to the open conversation (or to none). */
    live: (intent: GuideIntent | undefined): boolean => !intent || !('talk' in intent) || (intent.talk === T?.id && T.phase !== 'done'),
    /** What to type while a booking question is open (null: the normal composer placeholder). */
    placeholder: (): string | null => {
      if (!T || !isBooking(T) || T.phase !== 'asking') return null;
      switch (T.current) {
        case 'pickup':
        case 'drop':
          return 'Type a place or city';
        case 'material':
          return 'Type the material';
        case 'weight':
          return 'Type the weight, e.g. 12 tonnes';
        case 'pickupDate':
        case 'reportingAt':
          return 'Type a date and time, e.g. tomorrow 4 pm';
        default:
          return null;
      }
    },
    /** Is this chip the answer given to its question? */
    selected: (message: ChatMessage, chip: GuideChip): boolean => {
      const I = chip.intent;
      if (!T || I?.kind !== 'answer' || I.talk !== T.id) return false;
      const stored = (T.values[I.key] ?? '').trim();
      if (!stored) return false;
      if (I.key === 'contracts') return I.value.split(',').every((id) => contractIds(T.values).includes(id)) && !!I.value;
      if (I.key === 'weight') return `${stored} ${val(T, 'weightUnit')}` === I.value;
      return stored === I.value;
    },
    /** The booking summary of the open conversation, editable in place (null for any other card). */
    editorFor,
    switchMode,
    /** Does the open question keep the files waiting in the composer (a POD)? */
    keepsFiles: (): boolean => !!T && T.phase === 'asking' && T.current !== null && !!T.form.guideAction?.withFiles,
    /** The answers so far as "Label: value" lines (a spoken answer sent to the AI carries them). */
    answersText: (): string => {
      if (!T) return '';
      if (T.quick) {
        const d = T.values;
        const lines: [string, string | undefined][] = [
          ['Pickup', d.pickup],
          ['Drop', d.drop],
          ['Material', d.material],
          ['Pickup date and time', d.reportingAt],
          ['Weight', d.weight],
          ['Weight unit', d.weight ? d.weightUnit : ''],
        ];
        return T.phase === 'asking' && T.current !== null ? lines.filter(([, x]) => x).map(([l, x]) => `${l}: ${x}`).join('\n') : '';
      }
      if (isBooking(T)) return answerLines({ ...T.values, carriers: deriveCarriers(T.values, T.lane.data) }, T.form.fields);
      return T.form.fields.filter((f) => (T.values[f.key] ?? '').trim()).map((f) => `${f.label}: ${T.values[f.key]}${f.unit ? ' ' + f.unit : ''}`).join('\n');
    },
    reset: () => {
      tRef.current = null;
      rerender();
    },
    /** The open conversation as plain data, for the saved chat (null when none is open). */
    snapshot: (): unknown => (tRef.current && tRef.current.phase !== 'done' ? tRef.current : null),
    /** Puts back a saved conversation in the new chat: its answers, its open question and its card. */
    restore: (saved: unknown): void => {
      const T = saved as TalkState | null;
      if (!T || typeof T !== 'object' || typeof T.id !== 'string' || !T.form) return;
      talkSeq = Math.max(talkSeq, Number(/(\d+)$/.exec(T.id)?.[1] ?? 0));
      const R: TalkState = { ...T, epoch: chat.epochRef.current };
      tRef.current = R;
      // A step that was being prepared when the page was refreshed is offered again, never run on its own.
      if (R.quick && R.phase === 'review' && !R.quick.card) {
        R.phase = 'asking';
        R.current = null;
        tell({ text: 'That step was interrupted by the refresh. Shall I try again?', chips: [actChip(R, 'Try again', 'submit'), MENU_CHIP] });
      }
      rerender();
    },
    /** A confirmed card ends its talk: old choices stop being live, the chosen ones stay marked. */
    settle: (messages: ChatMessage[]): void => {
      // The AI prepared a booking from what was typed: the open form has done its job.
      const newest = messages[messages.length - 1];
      if (T?.quick && T.phase === 'asking' && newest?.action?.kind === 'CREATE_BOOKING') {
        T.phase = 'done';
        T.current = null;
        rerender();
        return;
      }
      if (!T || T.phase !== 'review') return;
      const card = [...messages].reverse().find((m) => m.action);
      if (card?.action?.status !== 'CONFIRMED') return;
      T.phase = 'done';
      T.current = null;
      T.sub = null;
      rerender();
    },
  };
}
