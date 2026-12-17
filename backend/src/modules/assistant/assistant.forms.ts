/**
 * Inline forms: the model calls `request_details` instead of asking the user to type. Choices come from the
 * server (resolved per company from a named `source`), never from the model. The form is shown to the user
 * and is not stored; the submitted values come back as a normal user message, one "Label: value" line each.
 */
import { randomUUID } from 'crypto';
import { prisma } from '../../lib/prisma';
import { PACKAGE_UNITS } from '../../constants/master.constants';
import { truckTypeNames } from '../masters/vehicle-type.service';
import { CANCEL_REASON_LABEL, EXCEPTION_KINDS, FIX_KINDS } from '../trips/exception.service';
import { where } from './tools/booking.tools';
import { canonCities } from './assistant.places';
import { completeBookingForm, MODE_LABEL, WEIGHT_UNITS } from './assistant.booking';
import type { Tool, ToolContext } from './assistant.types';

export const FORM_KINDS = ['choice', 'multi', 'date', 'datetime', 'number', 'text'] as const;
export type FormFieldKind = (typeof FORM_KINDS)[number];

export interface FormField {
  key: string;
  label: string;
  kind: FormFieldKind;
  options?: string[];
  required?: boolean;
  value?: string | number;
  unit?: string;
}
/** A full set of answers from an earlier booking on this route, one tap to fill: values use the form's own field keys. Never holds a price. */
export interface FormPreset {
  id: string;
  label: string;
  detail: string;
  values: Record<string, string | number>;
}
export interface FormView {
  id: string;
  title: string;
  fields: FormField[];
  /** Up to 3 earlier bookings on the same route (booking forms only). */
  presets?: FormPreset[];
  /** Presets for every recent route, keyed by the exact pickup and drop option strings, for forms where the route is still to be picked. */
  presetsByRoute?: { pickup: string; drop: string; presets: FormPreset[] }[];
}

export const MAX_FORM_FIELDS = 12;
export const MAX_FORM_OPTIONS = 20;
const MAX_TITLE = 80;
const MAX_LABEL = 40;
const MAX_OPTION = 80;
const MAX_VALUE = 200;
const MAX_UNIT = 12;
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

const title = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
const SIMPLE_SOURCES: Record<string, () => string[]> = {
  truckType: () => truckTypeNames(),
  packageUnit: () => [...PACKAGE_UNITS],
  weightUnit: () => WEIGHT_UNITS.map((u) => u.label),
  sourcingMode: () => Object.values(MODE_LABEL),
  paymentMode: () => ['UPI', 'Bank'],
  claimType: () => ['Damage', 'Shortage'],
  cancelReason: () => Object.values(CANCEL_REASON_LABEL),
  rejectReason: () => ['Amount is wrong', 'Not agreed with the carrier', 'Documents missing', 'Duplicate request', 'Other'],
  queryReason: () => ['Amount does not match the contract rate', 'Wrong detention charge', 'Claim not deducted', 'Other'],
  exceptionKind: () => EXCEPTION_KINDS.map((k) => title(k.toLowerCase())),
  fixKind: () => FIX_KINDS.map((k) => title(k.toLowerCase())),
  payer: () => ['Carrier', 'Shipper'],
  yesNo: () => ['Yes', 'No'],
};
export const FORM_SOURCES = [...Object.keys(SIMPLE_SOURCES), 'pickupAddress', 'dropAddress', 'material'] as const;

async function addressOptions(companyId: string, skipKind: 'DROP' | 'PICKUP'): Promise<string[]> {
  const rows = await prisma.address.findMany({
    where: { companyId, isActive: true, kind: { not: skipKind } },
    orderBy: { name: 'asc' },
    take: MAX_FORM_OPTIONS,
  });
  return rows.map(where);
}

/** Distinct material names of the company's most recent trips. */
async function materialOptions(companyId: string): Promise<string[]> {
  const rows = await prisma.trip.findMany({
    where: { shipperId: companyId, material: { not: null } },
    orderBy: { createdAt: 'desc' },
    take: 60,
    select: { material: true },
  });
  const names = new Set<string>();
  for (const r of rows)
    for (const n of (r.material ?? '').split(',')) {
      const t = n.trim();
      if (t && t.length <= MAX_OPTION) names.add(t);
    }
  return [...names].slice(0, MAX_FORM_OPTIONS);
}

/** Real choices for a source, for this company. Unknown sources give null. */
export async function resolveSource(ctx: ToolContext, source: string): Promise<string[] | null> {
  if (source === 'pickupAddress') return addressOptions(ctx.companyId, 'DROP');
  if (source === 'dropAddress') return addressOptions(ctx.companyId, 'PICKUP');
  if (source === 'material') return materialOptions(ctx.companyId);
  const simple = SIMPLE_SOURCES[source];
  return simple ? simple().slice(0, MAX_FORM_OPTIONS) : null;
}

const clean = (v: unknown, max: number) =>
  // eslint-disable-next-line no-control-regex
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** A label as the user reads it: format hints such as "(optional)" or "(YYYY-MM-DD)" removed (required and kind say it), and cut at a word, never mid-word. */
function cleanLabel(v: unknown): string {
  let s = clean(v, 200).replace(/\s*\((?:optional|required|yyyy[^)]*|dd[^)]*|hh[^)]*|in [^)]*)\)/gi, '').trim();
  if (s.length > MAX_LABEL) {
    const cut = s.slice(0, MAX_LABEL + 1);
    const sp = cut.lastIndexOf(' ');
    s = (sp > 8 ? cut.slice(0, sp) : s.slice(0, MAX_LABEL)).trim();
  }
  return s;
}

/** True when every required field already has a valid value (the builder drops values that do not match). */
export function isComplete(form: FormView): boolean {
  const required = form.fields.filter((f) => f.required);
  return required.length > 0 && required.every((f) => f.value !== undefined && f.value !== '');
}

/**
 * Lower case, no punctuation, single spaces, old or alternate city names mapped to the current one
 * (Bangalore = Bengaluru), and a trailing plural "s" dropped from each word (bags = bag).
 */
const fold = (t: string) =>
  canonCities(
    t
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim(),
  )
    .split(' ')
    .map((w) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w))
    .join(' ');

/**
 * Picks the option the model's value means: exact, else starts with, else contains (either way round), all
 * ignoring case, punctuation and plurals. The first step that finds anything must find exactly one; else undefined.
 */
function matchOption(options: string[], value: string): string | undefined {
  const v = fold(value);
  if (!v) return undefined;
  const folded = options.map((o) => ({ o, f: fold(o) }));
  const tiers = [
    (f: string) => f === v,
    (f: string) => f.startsWith(v) || f.split(' ').some((w) => w.startsWith(v)),
    (f: string) => f.includes(v) || (f.length >= 3 && v.includes(f)),
  ];
  for (const test of tiers) {
    const hit = folded.filter((x) => test(x.f));
    if (hit.length) return hit.length === 1 ? hit[0].o : undefined;
  }
  return undefined;
}

/** Checks and completes what the model sent. Returns null when nothing usable is left (the model then asks in text). */
export async function buildForm(ctx: ToolContext, args: Record<string, unknown>): Promise<FormView | null> {
  const formTitle = clean(args.title, MAX_TITLE);
  if (!Array.isArray(args.fields)) return null;
  const fields: FormField[] = [];
  const seen = new Set<string>();
  for (const raw of args.fields.slice(0, MAX_FORM_FIELDS)) {
    if (!raw || typeof raw !== 'object') continue;
    const f = raw as Record<string, unknown>;
    const key = typeof f.key === 'string' ? f.key.trim() : '';
    const label = cleanLabel(f.label);
    if (!KEY.test(key) || !label || seen.has(key) || !FORM_KINDS.includes(f.kind as FormFieldKind)) continue;
    let kind = f.kind as FormFieldKind;

    let options: string[] | undefined;
    if (typeof f.source === 'string' && f.source) {
      options = (await resolveSource(ctx, f.source)) ?? undefined;
    } else if (Array.isArray(f.options)) {
      options = [...new Set(f.options.map((o) => clean(o, MAX_OPTION)).filter(Boolean))].slice(0, MAX_FORM_OPTIONS);
    }
    if (kind === 'choice' || kind === 'multi') {
      // A choice with no real options (empty master data, bad source) can only be typed.
      if (options?.length) options = options.slice(0, MAX_FORM_OPTIONS);
      else (kind = 'text'), (options = undefined);
    } else options = undefined;

    let value: string | number | undefined;
    if (kind === 'number') {
      const n = typeof f.value === 'string' && f.value.trim() ? Number(f.value) : f.value;
      if (typeof n === 'number' && Number.isFinite(n)) value = n;
    } else if (f.value !== undefined && f.value !== null && f.value !== '') {
      const s = clean(String(f.value), MAX_VALUE);
      if (kind === 'choice') value = matchOption(options!, s);
      // Several options in one ", "-joined string (an option may hold a comma, such as a rupee amount): keep the ones contained in it.
      else if (kind === 'multi') value = options!.filter((o) => s.includes(o)).join(', ') || undefined;
      else if (kind === 'date') value = DATE.test(s) ? s : undefined;
      else if (kind === 'datetime') value = DATETIME.test(s) ? s : undefined;
      else value = s || undefined;
    }

    const unit = clean(f.unit, MAX_UNIT);
    seen.add(key);
    fields.push({
      key,
      label,
      kind,
      ...(options ? { options } : {}),
      required: f.required !== false,
      ...(value !== undefined ? { value } : {}),
      ...(unit && kind === 'number' ? { unit } : {}),
    });
  }
  if (!fields.length) return null;
  dropUnsaidDates(fields, ctx.userText);
  dropGuessedDateTimes(fields);
  return { id: randomUUID(), title: formTitle || 'Details', fields };
}

/** Day words (several languages), weekday and month names, and numeric dates: any of them means the user named a date. */
const DATE_WORD =
  /\b(today|tonight|tomorrow|tmrw|day after|next week|aaj|aj|kal|parso|parson|naale|nale|naalai|naalaiku|repu|udya|mon(day)?|tue(s|sday)?|wed(nesday)?|thu(rs|rsday)?|fri(day)?|sat(urday)?|sun(day)?|jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?|tarikh|tareekh)\b|\d{1,2}[/.-]\d{1,2}|\d{4}-\d{2}-\d{2}|\u0915\u0932|\u0906\u091c|\u092a\u0930\u0938\u094b\u0902|\u0ba8\u0bbe\u0bb3\u0bc8|\u0d28\u0d3e\u0d33\u0d46|\u0c30\u0c47\u0c2a\u0c41|\u0ca8\u0cbe\u0cb3\u0cc6/i;

/** A prefilled date nobody said is an invented default: drop it so the user is asked. Without message text, nothing is dropped. */
function dropUnsaidDates(fields: FormField[], userText?: string) {
  if (userText === undefined || DATE_WORD.test(userText)) return;
  for (const f of fields) if (f.kind === 'date' || f.kind === 'datetime') delete f.value;
}

/** Now in India time as YYYY-MM-DDTHH:mm, comparable as a string with datetime values. */
const indiaNow = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16);

/**
 * A prefilled date-time (the reporting time) is a guess, not an answer, when the form still has to ask for a date
 * (the pickup date) or when it is already past: the wizard would skip it and the booking would be refused.
 * Drop such values so the user is asked.
 */
function dropGuessedDateTimes(fields: FormField[]) {
  const dateStillAsked = fields.some((f) => f.kind === 'date' && f.value === undefined);
  const now = indiaNow();
  for (const f of fields) {
    if (f.kind !== 'datetime' || typeof f.value !== 'string') continue;
    if (dateStillAsked || f.value < now) delete f.value;
  }
}

/** The line that points at the presets: names what was sent on this route before. */
export function presetsLead(presets: FormPreset[]): string {
  const names = [...new Set(presets.map((p) => String(p.values.material ?? '').toLowerCase()).filter(Boolean))].slice(0, 2);
  const what = names.length ? names.join(' and ') : 'loads';
  return `You've sent ${what} on this route before. Tap one below to reuse it, or fill in something new.`;
}

export const REQUEST_DETAILS_TOOL_NAME = 'request_details';

/** Shared by the shipper and carrier toolsets. The form it builds is put on the turn, which then ends. */
export const REQUEST_DETAILS_TOOL: Tool = {
  spec: {
    name: REQUEST_DETAILS_TOOL_NAME,
    description: `Show the user an inline form to fill in by clicking, instead of asking in text. Use it whenever you need information from the user. Put ALL missing fields of one action in ONE form. Prefill value with anything the user already said. For choices set source (one of: ${FORM_SOURCES.join(', ')}) so the server supplies the real options; or give options yourself only for a short fixed list. After calling it, stop: the user's answers come back as a message of "Label: value" lines.`,
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Form heading, for example "Booking details"' },
        fields: {
          type: 'array',
          maxItems: MAX_FORM_FIELDS,
          items: {
            type: 'object',
            properties: {
              key: { type: 'string', description: 'Short identifier, letters and digits, for example pickup' },
              label: { type: 'string', description: 'What the user sees, for example Pickup' },
              kind: { type: 'string', enum: [...FORM_KINDS] },
              source: { type: 'string', enum: [...FORM_SOURCES] },
              options: { type: 'array', items: { type: 'string' } },
              required: { type: 'boolean', description: 'Default true; false for optional fields' },
              value: { description: 'Prefill, only what the user already said' },
              unit: { type: 'string', description: 'For numbers, for example tonnes' },
            },
            required: ['key', 'label', 'kind'],
          },
        },
      },
      required: ['title', 'fields'],
    },
  },
  label: 'Preparing a form',
  async run(ctx, args) {
    const form = await buildForm(ctx, args);
    if (form) await completeBookingForm(ctx, form);
    if (!form)
      return { error: 'The form was not valid. Ask the user for these details in a short plain message instead.' };
    // Everything required is already known (and no prepare_ call was rejected this turn): ask nothing, go on to the prepare_ tool.
    if (isComplete(form) && !ctx.prepareRejected) {
      const known = Object.fromEntries(form.fields.filter((f) => f.value !== undefined).map((f) => [f.key, f.value]));
      ctx.autoPrepare = known as Record<string, string | number>;
      return {
        shown: false,
        known,
        next: 'All required values are already known. Do not ask the user and do not show a form. Call the matching prepare_ tool now with these values (map them to its arguments).',
      };
    }
    if (ctx.shown) ctx.shown.form = form;
    if (ctx.shown && form.presets?.length) ctx.shown.lead = presetsLead(form.presets);
    return { shown: true, next: 'The form is on screen. Say one short line and stop; the answers will come as a message.' };
  },
};

export const FORM_PROMPT = `Collecting details: when you need information, call request_details instead of asking in text, alone in its turn with at most one short line. One form per action with ALL missing fields (optional ones required:false). Labels are short plain names, no hints like (optional) or (YYYY-MM-DD). Use source for choices (never invent options). Kinds: date (YYYY-MM-DD), datetime (YYYY-MM-DDTHH:mm, India time), number (with unit), text only for truly free input.
Prefill value ONLY with what the user said in ANY message (typed or spoken), never a default or guess (no date unless a day was named). For choices give the closest option; pass a place as the user said it, even an old or informal name (Bombay, Madras, Poona): the server maps it to the saved address. Translate goods named in Indian languages (gehu ka atta, chawal, cheeni, arisi) to English (Wheat atta, Rice, Sugar) before matching options. A booking form never asks for the truck type or the reporting time: the server recommends the truck from the weight and defaults the reporting time (09:00 on the pickup date), both shown on the card. Ask them only if the user raises them.
If every required value is known, NEVER show a form: call the prepare_ tool directly (the card is the confirmation). Ask only for what is missing or invalid.
A message may answer an open form (see "[form asked: ...; already known: ...]" in the previous assistant message): "Label: value" lines, typed text, and a last line "Spoken: ..." (speech). Combine them with the earlier known details; newer or spoken values override older ones. Submitted lines like "Pickup: Kochi Plant, Kochi" go straight to the prepare_ tool (map labels to arguments, for example Payment mode Bank is BANK). If a prepare_ tool returns problems, call request_details for only those fields, with the options it gave.
A booking form has only five questions: pickup, drop, material, pickupAt (ONE datetime field, label Pickup date and time) and weight (number, with weightUnit beside it, source weightUnit, prefilled tonnes unless the user said kg or pounds). Never add truck type, packages, carrier search, carriers or quote window: the server fills them in and shows them on the card. If a prepare_ tool says a form is already on screen, say nothing more.`;
