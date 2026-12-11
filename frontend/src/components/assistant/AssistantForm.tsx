'use client';

import { useEffect, useId, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { CHIP_CLASS } from './SuggestionChips';
import type { AssistantForm as FormSpec, AssistantFormField } from '@/types/assistant.types';

const OPTION_LIMIT = 6;
const INPUT_CLASS =
  'h-11 w-full rounded-btn border border-line-strong bg-white px-3 text-[14px] text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';
// A chosen pill uses its own class list instead of adding colours to CHIP_CLASS: stacked Tailwind colour
// classes resolve by stylesheet order, so CHIP_CLASS's bg-white / border-line-strong would hide the selection.
const SELECTED_CLASS =
  'min-h-[44px] rounded-full border border-brand bg-brand px-4 py-2 text-left text-[14px] font-semibold text-white hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60';

const iso = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/** A value that answers its question (used to skip prefilled fields and to enable Next). */
const isValid = (f: AssistantFormField, raw: string) => {
  const v = raw.trim();
  if (!v) return false;
  if (f.kind === 'date') return DATE_RE.test(v);
  if (f.kind === 'datetime') return DATETIME_RE.test(v);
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
const NEXT_CLASS =
  'inline-flex min-h-[44px] items-center justify-center rounded-btn bg-brand px-5 text-[14px] font-semibold text-white hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50';
const BACK_CLASS =
  'inline-flex min-h-[44px] items-center justify-center rounded-btn px-3 text-[14px] font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';

const initial = (f: AssistantFormField) => {
  if (f.value === undefined || f.value === null) return '';
  if (f.kind !== 'multi') return String(f.value);
  const opts = f.options ?? [];
  const parts = Array.isArray(f.value) ? f.value.map(String) : String(f.value).split(', ').map((s) => s.trim());
  const hit = opts.filter((o) => parts.includes(o) || (!Array.isArray(f.value) && String(f.value).includes(o)));
  return (hit.length ? hit : parts.filter((p) => opts.length === 0 && p)).join(SEP);
};

interface Props {
  form: FormSpec | undefined;
  onSubmit: (text: string) => void;
  /** Lets the chat read the answers chosen so far (for a spoken answer to continue this card). */
  answersRef?: MutableRefObject<(() => string) | null>;
}

/** Tap-to-answer card for the inputs the assistant needs. Renders nothing without a form. */
export function AssistantForm({ form, onSubmit, answersRef }: Props) {
  const uid = useId();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries((form?.fields ?? []).map((f) => [f.key, initial(f)])),
  );
  // Choice fields whose "Other…" input is open (also when a prefilled value is not one of the options).
  const [other, setOther] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      (form?.fields ?? []).filter((f) => f.kind === 'choice' && initial(f) && !(f.options ?? []).includes(initial(f))).map((f) => [f.key, true]),
    ),
  );
  const [query, setQuery] = useState<Record<string, string>>({});

  const { required, optional } = useMemo(
    () => ({
      required: (form?.fields ?? []).filter((f) => f.required),
      optional: (form?.fields ?? []).filter((f) => !f.required),
    }),
    [form],
  );

  // The questions to ask: required fields without a valid prefilled value. Fixed at mount.
  const [steps] = useState<AssistantFormField[]>(() =>
    (form?.fields ?? []).filter((x) => x.required && !isValid(x, initial(x))),
  );
  const [current, setCurrent] = useState<string>(steps[0]?.key ?? 'review');
  const [trail, setTrail] = useState<string[]>([]);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const currentRef = useRef(current);
  currentRef.current = current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const headRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const mounted = useRef(false);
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
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    headRef.current?.focus({ preventScroll: true });
    // Show the card's top (progress and question), not just the bottom of the chat.
    formRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [current]);

  if (!form || form.fields.length === 0) return null;

  const set = (key: string, v: string) =>
    setValues((s) => {
      const next = { ...s, [key]: v };
      // Changing a date field moves any chosen date-time onto that day, keeping its time,
      // so reporting time follows the pickup date instead of silently staying on the old day.
      const changed = form?.fields.find((x) => x.key === key);
      if (changed?.kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        for (const f of form?.fields ?? []) {
          const t = (next[f.key] ?? '').split('T')[1];
          if (f.kind === 'datetime' && t) next[f.key] = `${v}T${t}`;
        }
      }
      return next;
    });
  const ready = required.every((f) => isValid(f, values[f.key] ?? ''));

  const nextKey = () => steps.find((s) => !isValid(s, valuesRef.current[s.key] ?? ''))?.key ?? 'review';
  const go = (key: string) => {
    if (key === currentRef.current) return;
    setTrail((t) => [...t, currentRef.current]);
    setCurrent(key);
  };
  const goNext = () => go(nextKey());
  // Selecting a pill shows the selection first, then moves on.
  const adv = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(goNext, 250);
  };
  const goBack = () => {
    const prev = trail[trail.length - 1];
    if (prev === undefined) return;
    setTrail(trail.slice(0, -1));
    setCurrent(prev);
  };

  const submit = () => {
    if (!ready) return;
    const lines = form.fields
      .filter((f) => (values[f.key] ?? '').trim() !== '')
      .map((f) => `${f.label}: ${plain(f, values[f.key]!.trim())}${f.unit ? ' ' + f.unit : ''}`);
    onSubmit(lines.join('\n'));
  };

  const pill = (active: boolean) => (active ? SELECTED_CLASS : CHIP_CLASS);

  const renderChoice = (f: AssistantFormField, auto?: () => void) => {
    const options = f.options ?? [];
    const v = values[f.key] ?? '';
    const isOther = !!other[f.key];
    const big = options.length > OPTION_LIMIT;
    const q = (query[f.key] ?? '').trim().toLowerCase();
    const shown = big && q ? options.filter((o) => o.toLowerCase().includes(q)) : options;
    return (
      <>
        {big && (
          <input
            type="search"
            aria-label={`Search ${f.label}`}
            placeholder={`Search ${f.label.toLowerCase()}`}
            value={query[f.key] ?? ''}
            onChange={(e) => setQuery((s) => ({ ...s, [f.key]: e.target.value }))}
            className={`${INPUT_CLASS} mb-2`}
          />
        )}
        <div className={`flex flex-wrap gap-2 ${big ? 'max-h-48 overflow-y-auto' : ''}`}>
          {shown.map((o) => (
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
          {shown.length === 0 && <p className="text-[13px] text-ink-muted">No match. Use Other.</p>}
          <button
            type="button"
            aria-pressed={isOther}
            data-testid="assistant-form-option"
            onClick={() => {
              setOther((s) => ({ ...s, [f.key]: !s[f.key] }));
              if (!isOther && options.includes(v)) set(f.key, '');
            }}
            className={pill(isOther)}
          >
            Other…
          </button>
        </div>
        {isOther && (
          <input
            type="text"
            aria-label={`${f.label}, other`}
            placeholder={`Type ${f.label.toLowerCase()}`}
            value={options.includes(v) ? '' : v}
            onChange={(e) => set(f.key, e.target.value)}
            className={`${INPUT_CLASS} mt-2`}
          />
        )}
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
      <div role="group" aria-label={f.label} className="flex flex-wrap gap-2">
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
        <div className="flex flex-wrap gap-2">
          {quick.map(([label, d]) => (
            <button key={label} type="button" aria-pressed={v === d} data-testid="assistant-form-option" onClick={() => { set(f.key, d); auto?.(); }} className={pill(v === d)}>
              {label}
            </button>
          ))}
        </div>
        <input type="date" aria-label={`${f.label}, pick a date`} value={v} onChange={(e) => set(f.key, e.target.value)} className={`${INPUT_CLASS} mt-2 sm:max-w-[200px]`} />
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
        <div className="flex flex-wrap gap-2">
          {['09:00', '12:00', '15:00'].map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={v === `${day}T${t}`}
              data-testid="assistant-form-option"
              onClick={() => {
                set(f.key, `${day}T${t}`);
                auto?.();
              }}
              className={pill(v === `${day}T${t}`)}
            >
              {t}
              <span className="ml-1 text-[11px] font-normal text-ink-muted">{day}</span>
            </button>
          ))}
        </div>
        <label className="mt-2 block text-[12.5px] font-medium text-ink-soft">
          Or pick the exact date and time
          <input
            type="datetime-local"
            aria-label={`${f.label}, pick date and time`}
            value={datePart && timePart ? v : ''}
            onChange={(e) => set(f.key, e.target.value)}
            className={`${INPUT_CLASS} mt-1 sm:max-w-[260px]`}
          />
        </label>
      </>
    );
  };

  const renderNumber = (f: AssistantFormField) => {
    const v = values[f.key] ?? '';
    const n = Number(v);
    const step = (d: number) => set(f.key, String(Math.max(0, (Number.isFinite(n) && v !== '' ? n : 0) + d)));
    const pre = initial(f);
    const btn =
      'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-btn border border-line-strong bg-white text-lg font-semibold text-ink hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';
    return (
      <>
        <div className="flex items-center gap-2">
          <button type="button" aria-label={`Decrease ${f.label}`} onClick={() => step(-1)} className={btn}>
            −
          </button>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            aria-label={f.label}
            value={v}
            onChange={(e) => set(f.key, e.target.value)}
            className={`${INPUT_CLASS} w-28 text-center`}
          />
          <button type="button" aria-label={`Increase ${f.label}`} onClick={() => step(1)} className={btn}>
            +
          </button>
          {f.unit && <span className="text-[13px] text-ink-muted">{f.unit}</span>}
        </div>
        {pre && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" aria-pressed={v === pre} data-testid="assistant-form-option" onClick={() => set(f.key, pre)} className={pill(v === pre)}>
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
          value={values[f.key] ?? ''}
          onChange={(e) => set(f.key, e.target.value)}
          className={INPUT_CLASS}
        />
      )}
    </>
  );

  const renderField = (f: AssistantFormField) => (
    <fieldset key={f.key} className="min-w-0 border-0 p-0">
      <legend className="mb-1.5 text-[13px] font-semibold text-ink">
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
  const cur = form.fields.find((x) => x.key === current);
  const idx = steps.findIndex((s) => s.key === current);
  const total = steps.length;
  const answered = form.fields.filter((x) => isValid(x, values[x.key] ?? '') && x.key !== current);
  const announce = isReview
    ? 'Review your answers'
    : idx >= 0
      ? `Question ${idx + 1} of ${total}: ${cur?.label ?? ''}`
      : `Editing: ${cur?.label ?? ''}`;

  const summary = (label: string) =>
    answered.length > 0 && (
      <div data-testid="assistant-form-summary">
        <p className="mb-1 text-[11.5px] font-semibold text-ink-muted">{label}</p>
        <ul className="flex flex-wrap gap-1">
          {answered.map((x) => (
            <li key={x.key} className="max-w-full">
              <button
                type="button"
                onClick={() => go(x.key)}
                aria-label={`Change ${x.label}: ${shown(x, values[x.key]!.trim())}`}
                className="inline-flex min-h-[32px] max-w-full items-center rounded-full border border-line bg-canvas px-2.5 text-left text-[12px] text-ink hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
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

  return (
    <form
      ref={formRef}
      data-testid="assistant-form"
      aria-label={form.title}
      onSubmit={(e) => {
        e.preventDefault();
        if (isReview) submit();
        else if (cur && isValid(cur, values[cur.key] ?? '')) goNext();
      }}
      className="mt-2 flex scroll-mt-2 flex-col gap-4 rounded-2xl border border-line bg-white p-4 shadow-sm"
    >
      <p className="-mb-1 text-[12px] font-semibold uppercase tracking-wide text-ink-muted">{form.title}</p>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>
      {summary(isReview ? 'Your answers (tap to change)' : 'Already have')}
      {isReview ? (
        <div data-testid="assistant-form-step" data-step="review" className="flex flex-col gap-3">
          <h3 ref={headRef} tabIndex={-1} className="text-[17px] font-bold text-ink outline-none">
            {ready ? 'Ready to continue?' : 'Almost there'}
          </h3>
          {optional.length > 0 && (
            <details className="group">
              <summary className="flex min-h-[44px] cursor-pointer items-center text-[13px] font-semibold text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand">
                Add more details (optional)
              </summary>
              <div className="mt-2 flex flex-col gap-4">{optional.map(renderField)}</div>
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
              className={`${NEXT_CLASS} min-h-[48px] flex-1 text-[15px]`}
            >
              Continue
            </button>
          </div>
        </div>
      ) : (
        cur && (
          <div data-testid="assistant-form-step" data-step={cur.key} className="flex flex-col gap-3">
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
            <fieldset className="min-w-0 border-0 p-0" aria-label={cur.label}>
              {renderBody(cur, adv)}
            </fieldset>
            <div className="flex items-center gap-2">
              {trail.length > 0 && (
                <button type="button" onClick={goBack} data-testid="assistant-form-back" className={BACK_CLASS}>
                  Back
                </button>
              )}
              <button
                type="button"
                onClick={goNext}
                disabled={!isValid(cur, values[cur.key] ?? '')}
                data-testid="assistant-form-next"
                className={`${NEXT_CLASS} ml-auto`}
              >
                Next
              </button>
            </div>
          </div>
        )
      )}
    </form>
  );
}
