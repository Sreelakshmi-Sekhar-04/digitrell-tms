'use client';

import { useEffect, useId, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  BTN_GHOST_CLASS,
  BTN_PRIMARY_CLASS,
  INPUT_CLASS,
  OPTION_HINT_CLASS,
  TEXT,
  optionClass,
} from '@/constants/assistant.styles';
import { istDate, nowIstLocal } from '@/utils/date.utils';
import { cleanPrefill } from '@/utils/assistant-guide.utils';
import type { AssistantForm as FormSpec, AssistantFormField } from '@/types/assistant.types';

/** A choice with more options than this is a dropdown instead of chips. */
const OPTION_LIMIT = 6;
/** The dropdown's own value for "Other…" (never sent as an answer). */
const OTHER = '\u001eother';
// The server's rule for a booking: a pickup date from today (India) to 60 days ahead, and a reporting time that
// has not passed. Other forms' dates are left as the model asked for them.
const MAX_DAYS_AHEAD = 60;
const FUTURE_ONLY = new Set(['pickupDate', 'reportingAt']);
const futureOnly = (f: AssistantFormField) => FUTURE_ONLY.has(f.key);
const iso = (offset: number) => istDate(offset);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/** Earliest pickable moment: now, local, rounded up to the next 15 min (YYYY-MM-DDTHH:mm). */
const minDateTime = () => {
  const step = 15 * 60 * 1000;
  const d = new Date(Math.ceil(Date.now() / step) * step);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const PAST_HINT = 'That time has passed — pick a later one';
/** A date/datetime answer earlier than the earliest allowed moment. */
const isPast = (f: AssistantFormField, raw: string) => {
  const v = raw.trim();
  if (f.kind === 'date') return DATE_RE.test(v) && v < iso(0);
  if (f.kind === 'datetime') return DATETIME_RE.test(v) && v < minDateTime();
  return false;
};
/** A value that answers its question (used to skip prefilled fields and to enable Next). */
const isValid = (f: AssistantFormField, raw: string) => {
  const v = raw.trim();
  if (!v) return false;
<<<<<<< HEAD
<<<<<<< HEAD
  if (isPast(f, v)) return false;
  if (f.kind === 'date') return DATE_RE.test(v);
  if (f.kind === 'datetime') return DATETIME_RE.test(v);
=======
  if (f.kind === 'date') return DATE_RE.test(v) && (!futureOnly(f) || (v >= istDate(0) && v <= istDate(MAX_DAYS_AHEAD)));
  if (f.kind === 'datetime') return DATETIME_RE.test(v) && (!futureOnly(f) || v >= nowIstLocal());
>>>>>>> origin/main
=======
  if (isPast(f, v)) return false;
  if (f.kind === 'date') return DATE_RE.test(v);
  if (f.kind === 'datetime') return DATETIME_RE.test(v);
  if (f.kind === 'date') return DATE_RE.test(v) && (!futureOnly(f) || (v >= istDate(0) && v <= istDate(MAX_DAYS_AHEAD)));
  if (f.kind === 'datetime') return DATETIME_RE.test(v) && (!futureOnly(f) || v >= nowIstLocal());
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  if (f.kind === 'number') return Number.isFinite(Number(v)) && Number(v) > 0;
  return true;
};
// Multi answers are held as one string, ticked labels joined by SEP, so a label may contain ", ".
const SEP = '\u001f';
const ALL_RE = /^all(\s|$)/i;
const listOf = (v: string) => (v ? v.split(SEP).filter(Boolean) : []);
/** The answer as sent and shown: "a, b, c" for multi, the raw value otherwise. */
const plain = (f: AssistantFormField, v: string) => (f.kind === 'multi' ? listOf(v).join(', ') : v);
const shown = (f: AssistantFormField, v: string) => `${plain(f, v).replace('T', ' ')}${f.unit ? ' ' + f.unit : ''}`;
const NEXT_CLASS = BTN_PRIMARY_CLASS;
const BACK_CLASS = BTN_GHOST_CLASS;

const initial = (f: AssistantFormField) => {
  if (f.value === undefined || f.value === null) return '';
  if (f.kind !== 'multi') return String(f.value);
  const opts = f.options ?? [];
  const parts = Array.isArray(f.value)
    ? f.value.map(String)
    : String(f.value)
        .split(', ')
        .map((s) => s.trim());
  const hit = opts.filter((o) => parts.includes(o) || (!Array.isArray(f.value) && String(f.value).includes(o)));
  return (hit.length ? hit : parts.filter((p) => opts.length === 0 && p)).join(SEP);
};

/**
 * Related fields are asked together (one card per group) instead of one field per step. Keys are the booking
 * fields the assistant uses; any other form puts its fields in one "Details" group.
 */
const GROUPS: { id: string; title: string; keys: string[] }[] = [
  { id: 'route', title: 'Route', keys: ['pickup', 'drop'] },
  { id: 'schedule', title: 'Schedule', keys: ['pickupDate', 'reportingAt'] },
  {
    id: 'cargo',
    title: 'Truck and cargo',
    keys: ['truckType', 'material', 'packageQty', 'packageUnit', 'weight', 'weightUnit'],
  },
  { id: 'carrier', title: 'Find a carrier', keys: ['sourcingMode', 'carriers', 'quoteWindow'] },
];
const DETAILS = 'details';
/** A step that changes one answer that was not asked (prefilled), e.g. "edit:pickup". */
const EDIT = 'edit:';
const groupIdOf = (key: string) => GROUPS.find((g) => g.keys.includes(key))?.id ?? DETAILS;
const groupTitle = (id: string, formTitle: string) => GROUPS.find((g) => g.id === id)?.title ?? formTitle;
/** Kinds that are answered by one tap: a group made only of these moves on by itself once complete. */
const TAP_KINDS = new Set(['choice', 'date', 'datetime']);
/** Long option lists, multi-selects and date-time pickers take the card's full width; short ones sit side by side. */
const wide = (f: AssistantFormField) =>
  f.key !== 'pickup' &&
  f.key !== 'drop' &&
  f.key !== 'material' &&
  (f.kind === 'multi' ||
  f.kind === 'datetime' ||
  (f.kind === 'choice' && (f.options ?? []).length <= OPTION_LIMIT && (f.options ?? []).reduce((n, o) => n + o.length + 4, 0) > 40));
/** Forms with this many missing answers or fewer are asked on one card. */
const ONE_CARD_MAX = 3;

interface Props {
  form: FormSpec | undefined;
  /** The answers as "Label: value" lines, and by field key (multi answers joined with ", "). */
  onSubmit: (text: string, values: Record<string, string>) => void;
  /** Lets the chat read the answers chosen so far (for a spoken answer to continue this card). */
  answersRef?: MutableRefObject<(() => string) | null>;
  /** Draw the bubble tail (first bubble of the assistant's run). */
  tail?: boolean;
}

/** Tap-to-answer card for the inputs the assistant needs. Renders nothing without a form. */
<<<<<<< HEAD
<<<<<<< HEAD
export function AssistantForm({ form, onSubmit, answersRef, tail = false }: Props) {
=======
export function AssistantForm({ form: spec, onSubmit, answersRef }: Props) {
>>>>>>> origin/main
=======
export function AssistantForm({ form, onSubmit, answersRef, tail = false }: Props) {
export function AssistantForm({ form: spec, onSubmit, answersRef }: Props) {
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  const uid = useId();
  // The chat's booking form offers only today's options: a prefilled choice that is not one of them (a retired truck
  // type), or a date already past, is left blank and asked, because the server would refuse it. Fixed at mount.
  const [form] = useState<FormSpec | undefined>(() => {
    if (spec?.guided !== 'booking') return spec;
    const given = Object.fromEntries(spec.fields.filter((f) => !f.isDefault && f.value !== undefined).map((f) => [f.key, f.value as string | number]));
    const { kept } = cleanPrefill(spec.fields, given);
    return {
      ...spec,
      fields: spec.fields.map((f) => (f.isDefault || f.value === undefined || kept[f.key] !== undefined ? f : { ...f, value: undefined })),
    };
  });
  // Answers the user gave or that came from a prefill; a server default (weight unit) is selected but not listed.
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (form?.fields ?? []).map((f) => [
        f.key,
        // An unanswered weight unit starts on the first option (tonnes) so the weight step is all that is asked.
        f.key === 'weightUnit' && f.kind === 'choice' && !initial(f) ? (f.options?.[0] ?? '') : initial(f),
      ]),
    ),
  );
  // Choice fields whose "Other…" input is open (also when a prefilled value is not one of the options).
  const [other, setOther] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      (form?.fields ?? [])
        .filter((f) => f.kind === 'choice' && initial(f) && !(f.options ?? []).includes(initial(f)))
        .map((f) => [f.key, true]),
    ),
  );

  const { required, optional } = useMemo(
    () => ({
      required: (form?.fields ?? []).filter((f) => f.required),
      optional: (form?.fields ?? []).filter((f) => !f.required),
    }),
    [form],
  );

<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  // The questions to ask: required fields without a valid prefilled value. Fixed at mount.
  // The weight unit is answered inline beside the weight, so it is never a step of its own.
  const unitField = (form?.fields ?? []).some((x) => x.key === 'weight' && x.kind === 'number')
    ? (form?.fields ?? []).find((x) => x.key === 'weightUnit' && x.kind === 'choice' && (x.options ?? []).length > 0)
    : undefined;
  const [steps] = useState<AssistantFormField[]>(() =>
    (form?.fields ?? []).filter((x) => x.required && x.key !== unitField?.key && !isValid(x, initial(x))),
  );
  const [current, setCurrent] = useState<string>(steps[0]?.key ?? 'review');
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  // The groups to ask: those with a required field that has no valid prefilled value. Fixed at mount.
  // A short form (a few answers missing) is one card; a booking is a few grouped cards, never one per field.
  const [steps] = useState<string[]>(() => {
    const missing = (form?.fields ?? []).filter((x) => x.required && !isValid(x, initial(x)));
    if (missing.length <= ONE_CARD_MAX) return missing.length ? [DETAILS] : [];
    const ids = [...new Set(missing.map((f) => groupIdOf(f.key)))];
    const order = [...GROUPS.map((g) => g.id), DETAILS];
    return ids.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  });
  const [current, setCurrent] = useState<string>(steps[0] ?? 'review');
  /** The fields a step shows: its group's required fields (prefilled ones too, so they can be changed in place). */
  const fieldsOf = (step: string): AssistantFormField[] => {
    if (step.startsWith(EDIT)) return (form?.fields ?? []).filter((x) => x.key === step.slice(EDIT.length));
    const all = (form?.fields ?? []).filter((x) => x.required);
    if (step !== DETAILS) return all.filter((x) => groupIdOf(x.key) === step);
    // The one-card step: everything missing; else the fields outside the named groups.
    return steps.length === 1 && steps[0] === DETAILS
      ? all.filter((x) => !isValid(x, initial(x)))
      : all.filter((x) => groupIdOf(x.key) === DETAILS);
  };
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  const [trail, setTrail] = useState<string[]>([]);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const currentRef = useRef(current);
  currentRef.current = current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  const mounted = useRef(false);
  // Once the answers are sent the card is locked: repeated taps or Enter must not send twice.
  const submittedRef = useRef(false);
  const [submitted, setSubmitted] = useState(false);
<<<<<<< HEAD
=======
  const shownStep = useRef(current);
>>>>>>> origin/main
=======
  const shownStep = useRef(current);
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );
  // Expose the answers so far, in the same one-line-per-field format Continue sends.
  useEffect(() => {
    if (!answersRef) return;
    const read = () =>
      (form?.fields ?? [])
        .filter((x) => (valuesRef.current[x.key] ?? '').trim() !== '')
        .map((x) => `${x.label}: ${plain(x, valuesRef.current[x.key]!.trim())}${x.unit ? ' ' + x.unit : ''}`)
        .join('\n');
    answersRef.current = read;
    return () => {
      if (answersRef.current === read) answersRef.current = null;
    };
  }, [answersRef, form]);
  useEffect(() => {
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    // Typed steps put the cursor in their input; tap steps focus the question heading (read out by the live region).
    const typed = formRef.current?.querySelector<HTMLElement>(
      '[data-testid="assistant-form-step"] input[type="text"]:not([aria-label$=", other"]), [data-testid="assistant-form-step"] input[type="number"]',
    );
    (typed ?? headRef.current)?.focus({ preventScroll: true });
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    // Only a real change of step moves focus and scroll (not mount, and not React's dev double run of effects).
    if (shownStep.current === current) return;
    shownStep.current = current;
    headRef.current?.focus({ preventScroll: true });
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    // Show the card's top (progress and question), not just the bottom of the chat.
    formRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [current]);

  if (!form || form.fields.length === 0) return null;

  const set = (key: string, v: string) => {
    setTouched((t) => (t.has(key) ? t : new Set(t).add(key)));
    setValues((s) => {
      const next = { ...s, [key]: v };
      // Changing a date field moves any chosen date-time onto that day, keeping its time,
      // so reporting time follows the pickup date instead of silently staying on the old day.
      const changed = form?.fields.find((x) => x.key === key);
      if (changed?.kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        for (const f of form?.fields ?? []) {
          const t = (next[f.key] ?? '').split('T')[1];
          if (f.kind === 'datetime' && t) {
            const moved = `${v}T${t}`;
            // A time that has already passed today is not kept: it would be refused, so it is asked again.
            next[f.key] = futureOnly(f) && moved < nowIstLocal() ? '' : moved;
          }
        }
      }
      return next;
    });
  };
  const ready = required.every((f) => isValid(f, values[f.key] ?? ''));

  const stepDone = (step: string) => fieldsOf(step).every((f) => isValid(f, valuesRef.current[f.key] ?? ''));
  const nextKey = () => steps.find((st) => !stepDone(st)) ?? 'review';
  const go = (key: string) => {
    if (key === currentRef.current) return;
    setTrail((t) => [...t, currentRef.current]);
    setCurrent(key);
  };
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  // Moves to the next unanswered step; when none is left and every required answer is valid, sends the form (no review step).
  const goNext = () => {
    if (submittedRef.current) return;
    const k = nextKey();
    if (k === 'review' && required.every((f) => isValid(f, valuesRef.current[f.key] ?? ''))) {
      submitWith(valuesRef.current);
      return;
    }
    go(k);
  };
  // Selecting a pill shows the selection first, then moves on (only if still on the same step).
  const adv = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const key = currentRef.current;
    timerRef.current = setTimeout(() => {
      if (currentRef.current === key) goNext();
    }, 150);
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  const goNext = () => go(nextKey());
  // A pill that completes a tap-only group shows the selection first, then moves on.
  const adv = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      const step = currentRef.current;
      const fs = fieldsOf(step);
      if (step !== 'review' && fs.every((f) => TAP_KINDS.has(f.kind)) && stepDone(step)) goNext();
    }, 350);
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  };
  const goBack = () => {
    const prev = trail[trail.length - 1];
    if (prev === undefined) return;
    setTrail(trail.slice(0, -1));
    setCurrent(prev);
  };

  const submitWith = (vals: Record<string, string>) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitted(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    const lines = form.fields
      .filter((f) => (vals[f.key] ?? '').trim() !== '')
      .map((f) => `${f.label}: ${plain(f, vals[f.key]!.trim())}${f.unit ? ' ' + f.unit : ''}`);
    onSubmit(lines.join('\n'));
  const submit = () => {
    if (!ready) return;
<<<<<<< HEAD
<<<<<<< HEAD
=======
    const answered = form.fields.filter((f) => (values[f.key] ?? '').trim() !== '');
    const lines = answered.map((f) => `${f.label}: ${plain(f, values[f.key]!.trim())}${f.unit ? ' ' + f.unit : ''}`);
    onSubmit(lines.join('\n'), Object.fromEntries(answered.map((f) => [f.key, plain(f, values[f.key]!.trim())])));
  };
  const submit = () => {
    if (!ready) return;
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    submitWith(values);
  };

  const pickupV = (values.pickup ?? '').trim();
  const dropV = (values.drop ?? '').trim();
  const routePresets =
    pickupV && dropV && current !== 'pickup' && current !== 'drop'
      ? form.presetsByRoute?.find((r) => r.pickup === pickupV && r.drop === dropV)?.presets
      : undefined;
  const presets = (form.presets ?? routePresets ?? []).slice(0, 3);
  const applyPreset = (p: NonNullable<FormSpec['presets']>[number]) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    const next = { ...valuesRef.current };
    const nextOther: Record<string, boolean> = {};
    for (const f of form.fields) {
      const raw = p.values[f.key];
      if (raw === undefined || raw === null) continue;
      const v = String(raw).trim();
      if (!v) continue;
      if (f.kind === 'choice') {
        if (!(f.options ?? []).includes(v)) continue;
        nextOther[f.key] = false;
      } else if (f.kind === 'multi') {
        const hit = (f.options ?? []).filter((o) => v.split(',').map((s) => s.trim()).includes(o));
        if (!hit.length) continue;
        next[f.key] = hit.join(SEP);
        continue;
      }
      next[f.key] = v;
    }
    setValues(next);
    setOther((s) => ({ ...s, ...nextOther }));
    if (required.every((f) => isValid(f, next[f.key] ?? ''))) {
      submitWith(next);
      return;
    }
    const open = steps.find((s) => !isValid(s, next[s.key] ?? ''))?.key ?? 'review';
    valuesRef.current = next;
    go(open);
<<<<<<< HEAD
=======
    const answered = form.fields.filter((f) => (values[f.key] ?? '').trim() !== '');
    const lines = answered.map((f) => `${f.label}: ${plain(f, values[f.key]!.trim())}${f.unit ? ' ' + f.unit : ''}`);
    onSubmit(lines.join('\n'), Object.fromEntries(answered.map((f) => [f.key, plain(f, values[f.key]!.trim())])));
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  };

  const pill = optionClass;
  // The chat's own booking form offers only master-data values (addresses, truck types, units, carrier search);
  // a material may be new. Forms from the AI keep "Other…" on every choice.
  // A carrier choice sent as a code (the kind of problem) has no free text either: the server takes only its codes.
  const allowOther = (f: AssistantFormField) =>
    form.guided === 'booking' ? f.key === 'material' : !form.guideAction?.codes?.[f.key];

  const renderChoice = (f: AssistantFormField, auto?: () => void) => {
    const options = f.options ?? [];
    const v = values[f.key] ?? '';
    const isOther = !!other[f.key];
    const openOther = () => {
      setOther((s) => ({ ...s, [f.key]: !s[f.key] }));
      if (!isOther && options.includes(v)) set(f.key, '');
    };
    const otherInput = isOther && (
      <input
        type="text"
        aria-label={`${f.label}, other`}
        placeholder={`Type ${f.label.toLowerCase()}`}
        value={options.includes(v) ? '' : v}
        onChange={(e) => set(f.key, e.target.value)}
        className={`${INPUT_CLASS} mt-1.5`}
      />
    );
    // A long list is one dropdown (typing the first letters jumps to an option); a short one is one-tap chips.
    // The dropdown does not move on by itself: arrow keys change its value while the user is still choosing.
    if (options.length > OPTION_LIMIT)
      return (
        <>
          <select
            aria-label={f.label}
            data-testid="assistant-form-select"
            value={isOther ? OTHER : v}
            onChange={(e) => {
              if (e.target.value === OTHER) return openOther();
              setOther((s) => ({ ...s, [f.key]: false }));
              set(f.key, e.target.value);
            }}
            className={`${INPUT_CLASS} cursor-pointer ${v || isOther ? '' : 'text-ink-muted'}`}
          >
            <option value="" disabled={!!f.required}>
              Select {f.label.toLowerCase()}
            </option>
            {options.map((o) => (
              <option key={o} value={o} className="text-ink">
                {o}
              </option>
            ))}
            {allowOther(f) && (
              <option value={OTHER} className="text-ink">
                Other…
              </option>
            )}
          </select>
          {otherInput}
        </>
      );
    return (
      <>
        <div className="flex flex-wrap gap-1.5">
          {options.map((o) => (
            <button
              key={o}
              type="button"
              aria-pressed={!isOther && v === o}
              data-testid="assistant-form-option"
              onClick={() => {
                setOther((s) => ({ ...s, [f.key]: false }));
                set(f.key, !isOther && v === o && !f.required ? '' : o);
                auto?.();
              }}
              className={pill(!isOther && v === o)}
            >
              {o}
            </button>
          ))}
          {allowOther(f) && (
            <button
              type="button"
              aria-pressed={isOther}
              data-testid="assistant-form-option"
              onClick={openOther}
              className={pill(isOther)}
            >
              Other…
            </button>
          )}
        </div>
        {otherInput}
      </>
    );
  };

  const renderMulti = (f: AssistantFormField) => {
    const options = f.options ?? [];
    const ticked = listOf(values[f.key] ?? '');
    const allOpt = options.find((o) => ALL_RE.test(o.trim()));
    const toggle = (o: string) => {
      let next: string[];
      if (o === allOpt) {
        next = ticked.includes(o) ? [] : [...options];
      } else {
        next = ticked.includes(o) ? ticked.filter((t) => t !== o) : [...ticked, o];
        // Any manual change leaves "All" off; ticking the last remaining carrier turns it on.
        next = next.filter((t) => t !== allOpt);
        if (allOpt && options.filter((x) => x !== allOpt).every((x) => next.includes(x))) next = [...options];
      }
      set(f.key, options.filter((x) => next.includes(x)).join(SEP));
    };
    return (
      <div role="group" aria-label={f.label} className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={ticked.includes(o)}
            data-testid="assistant-form-option"
            onClick={() => toggle(o)}
            className={pill(ticked.includes(o))}
          >
            {o}
          </button>
        ))}
      </div>
    );
  };

  const renderDate = (f: AssistantFormField, auto?: () => void) => {
    const v = values[f.key] ?? '';
    const quick: [string, string][] = [
      ['Today', iso(0)],
      ['Tomorrow', iso(1)],
      ['Day after', iso(2)],
    ];
    return (
      <>
        <div className="flex flex-wrap gap-1.5">
          {quick.map(([label, d]) => (
            <button
              key={label}
              type="button"
              aria-pressed={v === d}
              data-testid="assistant-form-option"
              onClick={() => {
                set(f.key, d);
                auto?.();
              }}
              className={pill(v === d)}
            >
              {label}
            </button>
          ))}
        </div>
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        <input type="date" aria-label={`${f.label}, pick a date`} min={iso(0)} value={v} onChange={(e) => set(f.key, e.target.value)} className={`${INPUT_CLASS} mt-2 sm:max-w-[200px]`} />
        {isPast(f, v) && (
          <p role="alert" data-testid="assistant-form-past-hint" className="mt-1 text-[12.5px] font-medium text-danger">
            {PAST_HINT}
          </p>
        )}
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        <input
          type="date"
          aria-label={`${f.label}, pick a date`}
          value={v}
          min={futureOnly(f) ? istDate(0) : undefined}
          max={futureOnly(f) ? istDate(MAX_DAYS_AHEAD) : undefined}
          onChange={(e) => set(f.key, e.target.value)}
          className={`${INPUT_CLASS} mt-1.5 sm:max-w-[180px]`}
        />
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      </>
    );
  };

  const renderDateTime = (f: AssistantFormField, auto?: () => void) => {
    const v = values[f.key] ?? '';
    const [datePart, timePart] = v.split('T');
    const dateFields = (form?.fields ?? []).filter((x) => x.kind === 'date');
    const sibling = dateFields.find((x) => /pick\s*-?up/i.test(`${x.key} ${x.label}`)) ?? dateFields[0];
    const siblingDay = sibling ? (values[sibling.key] ?? '').trim() : '';
    const prefilledDay = initial(f).split('T')[0] ?? '';
    // The pickup date the user chose wins: a prefilled or earlier-picked day must not pin the pills to another date.
    const day = siblingDay || datePart || prefilledDay || iso(0);
    return (
      <>
        <div className="flex flex-wrap gap-1.5">
          {['09:00', '12:00', '15:00'].map((t) => (
            <button
              key={t}
              type="button"
              disabled={futureOnly(f) && `${day}T${t}` < nowIstLocal()}
              title={futureOnly(f) && `${day}T${t}` < nowIstLocal() ? 'That time has already passed today' : undefined}
              aria-pressed={v === `${day}T${t}`}
              data-testid="assistant-form-option"
              onClick={() => {
                set(f.key, `${day}T${t}`);
                auto?.();
              }}
              className={pill(v === `${day}T${t}`)}
            >
              {t}
              <span className={`${TEXT.meta} font-normal opacity-80`}>{day}</span>
            </button>
          ))}
        </div>
        <label className={`mt-1.5 block ${TEXT.small} font-medium text-ink-soft`}>
          Or pick the exact date and time
          <input
            type="datetime-local"
            aria-label={`${f.label}, pick date and time`}
            min={minDateTime()}
            value={datePart && timePart ? v : ''}
            min={futureOnly(f) ? nowIstLocal() : undefined}
            onChange={(e) => set(f.key, e.target.value)}
            className={`${INPUT_CLASS} mt-1 sm:max-w-[240px]`}
          />
        </label>
        {isPast(f, v) && (
          <p role="alert" data-testid="assistant-form-past-hint" className="mt-1 text-[12.5px] font-medium text-danger">
            {PAST_HINT}
          </p>
        )}
      </>
    );
  };

  const renderNumber = (f: AssistantFormField) => {
    const v = values[f.key] ?? '';
    const n = Number(v);
    const step = (d: number) => set(f.key, String(Math.max(0, (Number.isFinite(n) && v !== '' ? n : 0) + d)));
    const pre = initial(f);
    const unit = f.key === 'weight' ? unitField : undefined;
    const btn =
      'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-btn border border-line-strong bg-white text-[16px] font-semibold text-ink hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11';
    return (
      <>
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label={`Decrease ${f.label}`} onClick={() => step(-1)} className={btn}>
            −
          </button>
          <input
            type="number"
            inputMode="decimal"
            enterKeyHint={lastStep ? 'done' : 'next'}
            min={0}
            aria-label={f.label}
            value={v}
            onChange={(e) => set(f.key, e.target.value)}
<<<<<<< HEAD
<<<<<<< HEAD
            className={`${INPUT_CLASS} ${unit ? 'w-20 min-w-0' : 'w-28'} text-center`}
=======
            className={`${INPUT_CLASS} !w-24 text-center`}
>>>>>>> origin/main
=======
            className={`${INPUT_CLASS} ${unit ? 'w-20 min-w-0' : 'w-28'} text-center`}
            className={`${INPUT_CLASS} !w-24 text-center`}
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          />
          <button type="button" aria-label={`Increase ${f.label}`} onClick={() => step(1)} className={btn}>
            +
          </button>
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          {unit ? (
            <select
              aria-label={unit.label}
              data-testid="assistant-form-unit"
              value={values[unit.key] ?? ''}
              onChange={(e) => set(unit.key, e.target.value)}
              className={`${INPUT_CLASS} min-w-0 flex-1 px-2`}
            >
              {(unit.options ?? []).map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : (
            f.unit && <span className="text-[13px] text-ink-muted">{f.unit}</span>
          )}
<<<<<<< HEAD
=======
          {f.unit && <span className={`${TEXT.support} text-ink-muted`}>{f.unit}</span>}
>>>>>>> origin/main
=======
          {f.unit && <span className={`${TEXT.support} text-ink-muted`}>{f.unit}</span>}
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        </div>
        {pre && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              aria-pressed={v === pre}
              data-testid="assistant-form-option"
              onClick={() => set(f.key, pre)}
              className={pill(v === pre)}
            >
              {pre}
              {f.unit ? ` ${f.unit}` : ''}
            </button>
          </div>
        )}
      </>
    );
  };

  const renderBody = (f: AssistantFormField, auto?: () => void) => (
    <>
      {f.kind === 'choice' && renderChoice(f, auto)}
      {f.kind === 'multi' && renderMulti(f)}
      {f.kind === 'date' && renderDate(f, auto)}
      {f.kind === 'datetime' && renderDateTime(f, auto)}
      {f.kind === 'number' && renderNumber(f)}
      {f.kind === 'text' && (
        <input
          type="text"
          aria-label={f.label}
          id={`${uid}-${f.key}`}
          enterKeyHint={lastStep ? 'done' : 'next'}
          value={values[f.key] ?? ''}
          onChange={(e) => set(f.key, e.target.value)}
          className={INPUT_CLASS}
        />
      )}
    </>
  );

  const renderField = (f: AssistantFormField) => (
    <fieldset key={f.key} data-field={f.key} className="min-w-0 border-0 p-0">
      <legend className={`mb-1 ${TEXT.option} font-semibold text-ink`}>
        {f.label}
        {f.required ? (
          <>
            <span aria-hidden="true" className="text-tone-danger">
              {' *'}
            </span>
            <span className="sr-only"> (required)</span>
          </>
        ) : null}
      </legend>
      {renderBody(f)}
    </fieldset>
  );

  const isReview = current === 'review';
  const curFields = isReview ? [] : fieldsOf(current);
  const curTitle = current.startsWith(EDIT)
    ? (curFields[0]?.label ?? form.title)
    : current === DETAILS
      ? form.title
      : groupTitle(current, form.title);
  const idx = steps.indexOf(current);
  const total = steps.length;
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  // True when this is the only unanswered step left (Enter then sends the form).
  const lastStep = steps.every((s) => s.key === current || isValid(s, values[s.key] ?? ''));
  const hideNext = cur?.kind === 'choice' && !other[cur.key];
  const answered = form.fields.filter((x) => isValid(x, values[x.key] ?? '') && x.key !== current && x.key !== unitField?.key);
<<<<<<< HEAD
=======
  const shownNow = new Set(curFields.map((f) => f.key));
  const answered = form.fields.filter((x) => isValid(x, values[x.key] ?? '') && !shownNow.has(x.key) && (!x.isDefault || touched.has(x.key)));
>>>>>>> origin/main
=======
  const shownNow = new Set(curFields.map((f) => f.key));
  const answered = form.fields.filter((x) => isValid(x, values[x.key] ?? '') && !shownNow.has(x.key) && (!x.isDefault || touched.has(x.key)));
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  const announce = isReview
    ? 'Review your answers'
    : idx >= 0
      ? `Step ${idx + 1} of ${total}: ${curTitle}`
      : `Editing: ${curTitle}`;
  // Tapping an answer opens the group it belongs to (the one-card step for a short form).
  const stepFor = (key: string) => {
    const own = [...steps, groupIdOf(key)].find((st) => fieldsOf(st).some((f) => f.key === key));
    return own ?? `${EDIT}${key}`;
  };

  const summary = (label: string) =>
    answered.length > 0 && (
      <div data-testid="assistant-form-summary">
        <p className={`mb-1 ${TEXT.small} font-semibold text-ink-muted`}>{label}</p>
        <ul className="flex flex-wrap gap-1">
          {answered.map((x) => (
            <li key={x.key} className="max-w-full">
              <button
                type="button"
                onClick={() => go(x.required ? stepFor(x.key) : 'review')}
                aria-label={`Change ${x.label}: ${shown(x, values[x.key]!.trim())}`}
                data-testid="assistant-form-answer"
                className={`inline-flex min-h-[28px] max-w-full items-center rounded-full border border-line bg-canvas px-2.5 text-left ${TEXT.small} text-ink hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[44px]`}
              >
                <span className="truncate">
                  <span className="text-ink-muted">{x.label}: </span>
                  <span className="font-medium">{shown(x, values[x.key]!.trim())}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );

  const curDone = curFields.every((f) => isValid(f, values[f.key] ?? ''));
  const isLastStep = !isReview && nextKey() === 'review' && curDone;

  return (
    <form
      ref={formRef}
      data-testid="assistant-form"
      aria-label={form.title}
      onSubmit={(e) => {
        e.preventDefault();
        if (isReview) submit();
        else if (curDone) goNext();
      }}
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      className={`relative flex w-full min-w-0 max-w-[min(92%,440px)] scroll-mt-2 flex-col gap-4 rounded-lg bg-chat-in p-3.5 text-ink shadow-[0_1px_1px_rgba(23,33,43,.14)] ${tail ? 'rounded-tl-none' : ''}`}
    >
      {tail && (
        <span
          aria-hidden="true"
          className="absolute -left-[7px] top-0 h-3 w-2 bg-chat-in [clip-path:polygon(100%_0,0_0,100%_100%)]"
        />
      )}
      <p className="-mb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-muted">{form.title}</p>
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      className="mt-2 flex scroll-mt-2 flex-col gap-2.5 rounded-xl border border-line bg-white p-3 shadow-sm"
    >
      <div className="-mb-0.5 flex flex-wrap items-center justify-between gap-2">
        <p className={`${TEXT.small} font-semibold uppercase tracking-wide text-ink-muted`}>{form.title}</p>
        {total > 1 && (
          <ol aria-hidden="true" className="flex items-center gap-1" data-testid="assistant-form-progress">
            {steps.map((st, i) => (
              <li
                key={st}
                title={groupTitle(st, form.title)}
                className={`h-1.5 w-6 rounded-full ${isReview || i <= idx ? 'bg-brand' : 'bg-line'}`}
              />
            ))}
          </ol>
        )}
      </div>
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
      {summary(isReview ? 'Your answers (tap to change)' : 'Already have (tap to change)')}
      {isReview ? (
        <div data-testid="assistant-form-step" data-step="review" className="flex flex-col gap-2">
          <h3 ref={headRef} tabIndex={-1} className={`${TEXT.heading} text-ink outline-none`}>
            {ready ? 'All set. Anything else to add?' : 'Almost there'}
          </h3>
          {optional.length > 0 && (
            <details className="group" data-testid="assistant-form-optional">
              <summary className={`flex min-h-[32px] cursor-pointer items-center ${TEXT.option} font-semibold text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[44px]`}>
                + Add more details (optional)
              </summary>
              <div className="mt-1.5 grid grid-cols-1 gap-3 sm:grid-cols-2">{optional.map(renderField)}</div>
            </details>
          )}
          <div className="flex items-center gap-2">
            {trail.length > 0 && (
              <button type="button" onClick={goBack} data-testid="assistant-form-back" className={BACK_CLASS}>
                Back
              </button>
            )}
            <button
              type="submit"
              disabled={!ready}
              data-testid="assistant-form-submit"
              className={`${NEXT_CLASS} flex-1 sm:flex-none sm:px-6`}
            >
              {form.guided === 'booking' ? 'Show booking summary' : 'Continue'}
            </button>
          </div>
        </div>
      ) : (
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        cur && (
          <div data-testid="assistant-form-step" data-step={cur.key} className="flex flex-col gap-3">
            {presets.length > 0 && (
              <div data-testid="assistant-form-presets">
                <p className="mb-1.5 text-[12px] font-semibold text-ink-muted">From your past bookings on this route</p>
                <ul className="flex flex-col gap-1.5">
                  {presets.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        data-testid="assistant-form-preset"
                        aria-label={`Use: ${p.label}, ${p.detail}`}
                        onClick={() => applyPreset(p)}
                        className="flex min-h-[44px] w-full flex-col items-start rounded-btn border border-line-strong bg-white px-3 py-2 text-left hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
                      >
                        <span className="text-[14px] font-bold text-ink">{p.label}</span>
                        <span className="text-[12px] text-ink-muted">{p.detail}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[12px] text-ink-muted">or fill in something new</p>
              </div>
            )}
            {idx >= 0 && (
              <div>
                <p className="mb-1 text-[12px] font-semibold text-ink-muted" aria-hidden="true">
                  {idx + 1} of {total}
                </p>
                <div className="h-1 overflow-hidden rounded-full bg-line" aria-hidden="true">
                  <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${((idx + 1) / total) * 100}%` }} />
                </div>
              </div>
            )}
            <h3 ref={headRef} tabIndex={-1} className="text-[17px] font-bold leading-snug text-ink outline-none">
              {cur.label}
              {cur.unit ? <span className="font-normal text-ink-muted"> ({cur.unit})</span> : null}
            </h3>
            <fieldset className="min-w-0 border-0 p-0" aria-label={cur.label} disabled={submitted}>
              {renderBody(cur, adv)}
            </fieldset>
            <div className="flex items-center gap-2">
              {trail.length > 0 && (
                <button type="button" onClick={goBack} disabled={submitted} data-testid="assistant-form-back" className={BACK_CLASS}>
                  Back
                </button>
              )}
              {!hideNext && (
                <button
                  type="submit"
                  disabled={submitted || !isValid(cur, values[cur.key] ?? '')}
                  data-testid="assistant-form-next"
                  className={`${NEXT_CLASS} ml-auto`}
                >
                  Next
                </button>
              )}
            </div>
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        <div data-testid="assistant-form-step" data-step={current} className="flex flex-col gap-2.5">
          <h3 ref={headRef} tabIndex={-1} className={`${TEXT.heading} text-ink outline-none`}>
            {curTitle}
            {idx >= 0 && total > 1 && (
              <span className={`ml-2 align-middle ${TEXT.small} font-semibold text-ink-muted`}>
                Step {idx + 1} of {total}
              </span>
            )}
          </h3>
          <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">
            {curFields.map((f) => (
              <fieldset
                key={f.key}
                data-testid="assistant-form-field"
                data-field={f.key}
                className={`min-w-0 border-0 p-0 ${wide(f) ? 'sm:col-span-2' : ''}`}
              >
                <legend className={`mb-1 ${TEXT.option} font-semibold text-ink`}>
                  {f.label}
                  {f.unit ? <span className="font-normal text-ink-muted"> ({f.unit})</span> : null}
                  <span aria-hidden="true" className="text-tone-danger">
                    {' *'}
                  </span>
                  <span className="sr-only"> (required)</span>
                </legend>
                {renderBody(f, adv)}
              </fieldset>
            ))}
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          </div>
          <div className="flex items-center gap-2">
            {trail.length > 0 && (
              <button type="button" onClick={goBack} data-testid="assistant-form-back" className={BACK_CLASS}>
                Back
              </button>
            )}
            <button
              type="submit"
              disabled={!curDone}
              data-testid="assistant-form-next"
              className={`${NEXT_CLASS} ml-auto sm:px-6`}
            >
              {isLastStep ? 'Review' : 'Continue'}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
