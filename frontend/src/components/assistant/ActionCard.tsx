'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { safeHref } from '@/utils/assistant.utils';
import { Button } from '@/components/ui/Button';
import { BTN_SECONDARY_CLASS, CARD_CLASS, TEXT } from '@/constants/assistant.styles';
import { effectiveStatus } from '@/utils/assistant-guide.utils';
import type { ActionStatus, AssistantAction } from '@/types/assistant.types';

interface Props {
  action: AssistantAction;
  onPatch: (id: string, patch: Partial<AssistantAction>) => void;
  onRefresh: () => void;
  /** Switches sourcing mode; resolves once the new card is appended, rejects on failure. */
  onSwitch?: (id: string, mode: 'BROADCAST' | 'CONTRACT') => Promise<void>;
  onNavigate: () => void;
  /** Draw the bubble tail (first bubble of the assistant's run). */
  tail?: boolean;
  /** When the card arrived, shown as HH:mm in the bubble. */
  time?: Date;
}

const EXPIRED_TEXT = 'This request expired — ask the assistant again.';
const DANGER_TEXT = 'This cannot be undone.';

/** Confirm card under an assistant message: all values are shown as plain text. */
<<<<<<< HEAD
<<<<<<< HEAD
export function ActionCard({ action, onPatch, onRefresh, onSwitch, onNavigate, tail = false, time }: Props) {
  const [busy, setBusy] = useState<'confirm' | 'cancel' | 'switch' | null>(null);
  const busyRef = useRef(false);
=======
=======
export function ActionCard({ action, onPatch, onRefresh, onSwitch, onNavigate, tail = false, time }: Props) {
  const [busy, setBusy] = useState<'confirm' | 'cancel' | 'switch' | null>(null);
  const busyRef = useRef(false);
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
export function ActionCard({ action, onPatch, onRefresh, onNavigate }: Props) {
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  // A second click in the same tick must not send twice (state is stale until the next render).
  const inFlight = useRef(false);
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
  // `detail` set means "no retry": the person has to change something or ask again.
  const [error, setError] = useState<{ message: string; retry?: 'confirm' | 'cancel' | 'switch'; detail?: string[] } | null>(null);

  const select = action.select;
  const [picked, setPicked] = useState<string[]>(() => (select ? select.options.filter((o) => o.selected).map((o) => o.id) : []));
  const belowMin = !!select && picked.length < select.min;

  const status: ActionStatus = effectiveStatus(action);
  const pending = status === 'PENDING';
  const base = `/assistant/actions/${encodeURIComponent(action.id)}`;

<<<<<<< HEAD
<<<<<<< HEAD
  async function run(kind: 'confirm' | 'cancel' | 'switch') {
    if (busyRef.current) return;
    busyRef.current = true;
=======
  async function run(kind: 'confirm' | 'cancel') {
    if (busy || inFlight.current) return;
    inFlight.current = true;
>>>>>>> origin/main
=======
  async function run(kind: 'confirm' | 'cancel' | 'switch') {
    if (busyRef.current) return;
    busyRef.current = true;
  async function run(kind: 'confirm' | 'cancel') {
    if (busy || inFlight.current) return;
    inFlight.current = true;
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'switch') {
        if (!action.switch || !onSwitch) return;
        try {
          await onSwitch(action.id, action.switch.mode);
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            if (e.body.code === 'ACTION_EXPIRED') onPatch(action.id, { status: 'EXPIRED' });
            else if (e.body.code === 'ACTION_STALE') setError({ message: e.body.message, detail: [] });
            else onRefresh();
          } else if (e instanceof ApiError && e.status === 403) {
            setError({ message: e.body.message || "You don't have permission to do this.", detail: [] });
          } else {
            setError({ message: "Couldn't switch. Please try again.", retry: 'switch' });
          }
        }
        return;
      }
      const r = await api<{ status: ActionStatus; result?: AssistantAction['result'] }>(`${base}/${kind}`, {
        method: 'POST',
        ...(kind === 'confirm' && select ? { json: { selected: picked } } : {}),
      });
      onPatch(action.id, { status: r.status, ...(r.result ? { result: r.result } : {}) });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        if (e.body.code === 'ACTION_EXPIRED') onPatch(action.id, { status: 'EXPIRED' });
        else if (e.body.code === 'ACTION_ALREADY_DONE') onRefresh();
        // Any other refusal (the offer closed, the shipment moved on) is a rule of the app: say it, never hide it.
        else setError({ message: e.body.message || 'This can no longer be done.', detail: [] });
      } else if (e instanceof ApiError && e.status === 400) {
        setError({
          message: 'Ask the assistant to change these details.',
          retry: kind,
          detail: e.body.fields ? Object.values(e.body.fields) : e.body.message ? [e.body.message] : [],
        });
      } else if (e instanceof ApiError && e.status === 403) {
        setError({ message: e.body.message || "You don't have permission to do this.", detail: [] });
      } else {
        setError({ message: "That didn't go through. Please try again.", retry: kind });
      }
    } finally {
<<<<<<< HEAD
<<<<<<< HEAD
      busyRef.current = false;
=======
      inFlight.current = false;
>>>>>>> origin/main
=======
      busyRef.current = false;
      inFlight.current = false;
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      setBusy(null);
    }
  }

  const detailOnly = error?.detail !== undefined;
  const tripId = action.result?.tripId ?? action.tripId;
  const tripNumber = action.result?.tripNumber ?? action.tripNumber;
  const resultHref = safeHref(action.result?.href) ?? (tripId ? `/shipments/${encodeURIComponent(tripId)}` : null);

  return (
    <section
      data-testid="assistant-action-card"
      data-status={status}
      aria-label={action.title}
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      className={`relative w-full min-w-0 max-w-[min(92%,440px)] rounded-lg bg-chat-in text-ink shadow-[0_1px_1px_rgba(23,33,43,.14)] ${tail ? 'rounded-tl-none' : ''} ${action.superseded ? 'opacity-70' : ''}`}
    >
      {tail && (
        <span
          aria-hidden="true"
          className="absolute -left-[7px] top-0 h-3 w-2 bg-chat-in [clip-path:polygon(100%_0,0_0,100%_100%)]"
        />
      )}
      <h4 className="rounded-t-lg border-b border-dashed border-line-strong bg-brand-soft px-3.5 py-2.5 text-[14px] font-bold">{action.title}</h4>
      <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 px-3.5 py-2 text-[13px]">
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      className={`mt-2 ${CARD_CLASS} text-ink`}
    >
      <h4 className={`border-b border-dashed border-line-strong bg-brand-soft px-3 py-2 ${TEXT.subheading}`}>{action.title}</h4>
      <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 px-3 py-1 text-[13px] leading-snug">
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        {action.lines.map((l, i) => {
          const key = /offer|amount|price|total|rate|₹/i.test(l.label + l.value);
          return (
            <div
              key={`${l.label}-${i}`}
              data-testid="assistant-action-line"
<<<<<<< HEAD
<<<<<<< HEAD
              className={`col-span-2 grid grid-cols-subgrid items-baseline py-1.5 ${i > 0 ? 'border-t border-line-faint' : ''} ${key ? '-mx-3.5 bg-brand-tint px-3.5' : ''}`}
=======
              className={`col-span-2 grid grid-cols-subgrid items-baseline py-1 ${i > 0 ? 'border-t border-line-faint' : ''} ${key ? '-mx-3 bg-brand-tint px-3' : ''}`}
>>>>>>> origin/main
=======
              className={`col-span-2 grid grid-cols-subgrid items-baseline py-1.5 ${i > 0 ? 'border-t border-line-faint' : ''} ${key ? '-mx-3.5 bg-brand-tint px-3.5' : ''}`}
              className={`col-span-2 grid grid-cols-subgrid items-baseline py-1 ${i > 0 ? 'border-t border-line-faint' : ''} ${key ? '-mx-3 bg-brand-tint px-3' : ''}`}
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
            >
              <dt className="text-ink-muted">{l.label}</dt>
              <dd className={`break-words text-right ${key ? 'text-[15px] font-bold text-brand-dark' : 'font-medium'}`}>{l.value}</dd>
            </div>
          );
        })}
      </dl>
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      {select && (
        <fieldset className="min-w-0 border-t border-line-faint px-3.5 py-2" disabled={!pending || busy !== null}>
          <legend className="sr-only">{select.label}</legend>
          <div className="flex items-center justify-between gap-2 py-1">
            <span aria-hidden="true" className="text-[13px] font-bold">{select.label}</span>
            {pending && (
              <button
                type="button"
                data-testid="assistant-select-all"
                onClick={() =>
                  setPicked(picked.length === select.options.length ? [] : select.options.map((o) => o.id))
                }
                className="inline-flex min-h-[44px] items-center px-2 text-[13px] font-semibold text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              >
                {picked.length === select.options.length ? 'Clear all' : 'Select all'}
              </button>
            )}
          </div>
          <ul className="flex flex-col">
            {select.options
              .filter((o) => pending || picked.includes(o.id))
              .map((o) => {
                const noteId = `${action.id}-${o.id}-note`;
                return (
                  <li key={o.id} className="border-t border-line-faint first:border-t-0">
                    <label
                      data-testid="assistant-carrier-option"
                      className={`flex min-h-[44px] w-full items-start gap-3 py-2 ${pending ? 'cursor-pointer' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={picked.includes(o.id)}
                        disabled={!pending}
                        aria-describedby={o.note ? noteId : undefined}
                        onChange={(e) =>
                          setPicked((p) => (e.target.checked ? [...p, o.id] : p.filter((x) => x !== o.id)))
                        }
                        className="mt-0.5 h-5 w-5 shrink-0 accent-[#0F766E]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-[14px] font-bold">{o.name}</span>
                        <span className="block break-words text-[12.5px] text-ink-muted">{o.detail}</span>
                        {o.note &&
                          (o.warn ? (
                            <span
                              id={noteId}
                              data-testid="assistant-carrier-warning"
                              className="mt-0.5 flex items-start gap-1 text-[12.5px] font-semibold text-attention"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0">
                                <path d="M12 3 2 20h20L12 3z" />
                                <path d="M12 10v4M12 17.5v.01" />
                              </svg>
                              <span className="sr-only">Warning: </span>
                              {o.note}
                            </span>
                          ) : (
                            <span id={noteId} className="mt-0.5 block text-[12.5px] text-ink-muted">{o.note}</span>
                          ))}
                      </span>
                    </label>
                  </li>
                );
              })}
          </ul>
          <p data-testid="assistant-select-count" className="py-1 text-[12.5px] text-ink-muted">
            {pending
              ? `${picked.length} of ${select.options.length} selected`
              : `Sent to ${picked.length} of ${select.options.length}`}
          </p>
        </fieldset>
      )}
      <div className="px-3.5 pb-1">
<<<<<<< HEAD
=======
      <div className="px-3 pb-3">
>>>>>>> origin/main
=======
      <div className="px-3 pb-3">
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c

      {pending && (
        <>
          {action.danger && (
            <p data-testid="assistant-action-warning" className="mt-1 text-[13px] font-semibold text-tone-danger">
              {DANGER_TEXT}
            </p>
          )}
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-ink-muted">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            Confirm within 15 min
          </p>
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button
              size="sm"
              className={`[@media(pointer:coarse)]:min-h-[44px] sm:min-w-[140px] ${action.danger ? '!bg-tone-danger hover:opacity-90' : ''}`}
              data-testid="assistant-action-confirm"
              loading={busy === 'confirm'}
              disabled={busy !== null}
              onClick={() => void run('confirm')}
            >
              {action.confirmLabel || 'Confirm'}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="[@media(pointer:coarse)]:min-h-[44px] sm:min-w-[96px]"
              data-testid="assistant-action-cancel"
              loading={busy === 'cancel'}
              disabled={busy !== null}
              onClick={() => void run('cancel')}
            >
              Cancel
            </Button>
            <p className={`flex items-center gap-1.5 ${TEXT.small} text-ink-muted sm:ml-auto`}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
              Confirm within 15 min
            </p>
          </div>
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        </>
      )}

      <div aria-live="polite" role="status" className="mt-1.5 text-[13px] empty:hidden">
        {status === 'CONFIRMED' && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-tone-success" data-testid="assistant-action-result">
              {action.result?.message ?? (tripNumber ? 'Booked' : 'Done')}
              {!action.result?.message && tripNumber && (
                <>
                  {' '}
                  <Link
                    href={resultHref ?? '#'}
                    onClick={onNavigate}
                    data-testid="assistant-action-result-link"
                    className="underline"
                  >
                    {tripNumber}
                  </Link>
                </>
              )}
            </span>
            {resultHref && (
              <Link
                href={resultHref}
                onClick={onNavigate}
                data-testid={action.result?.message ? 'assistant-action-result-link' : undefined}
                className={BTN_SECONDARY_CLASS}
              >
                {action.kind === 'CREATE_BOOKING' ? 'View shipment' : 'View'}
              </Link>
            )}
          </div>
        )}
        {status === 'CANCELLED' && !action.superseded && <span className="font-semibold text-ink-muted">Cancelled</span>}
        {action.superseded && (
          <span data-testid="assistant-action-superseded" className="text-[12.5px] text-ink-muted">
            Replaced below
          </span>
        )}
        {status === 'EXPIRED' && <span className="font-semibold text-tone-danger">{EXPIRED_TEXT}</span>}
      </div>

      {error && pending && (
        <div
          role="alert"
          data-testid="assistant-action-error"
          className="mt-2 rounded-btn bg-tone-danger-bg px-3 py-2 text-[13px] text-tone-danger"
        >
          <p>{error.message}</p>
          {error.detail && error.detail.length > 0 && (
            <ul className="mt-1 list-disc pl-4">
              {error.detail.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
          {!detailOnly && (
            <Button variant="secondary" size="sm" className="mt-2 [@media(pointer:coarse)]:min-h-[44px]" onClick={() => void run(error.retry ?? 'confirm')}>
              Try again
            </Button>
          )}
        </div>
      )}
      {time && (
        <div className="mt-1 flex justify-end pb-1 text-[11px] leading-none text-ink-muted">
          <time dateTime={time.toISOString()}>
            {String(time.getHours()).padStart(2, '0')}:{String(time.getMinutes()).padStart(2, '0')}
          </time>
        </div>
      )}
      </div>

      {pending && (
        <div className="mt-1 flex flex-col border-t border-line">
          {belowMin && (
            <p id={`${action.id}-min-hint`} data-testid="assistant-select-hint" className="px-3.5 pt-2 text-center text-[12.5px] text-ink-muted">
              Pick at least one carrier
            </p>
          )}
          <button
            type="button"
            data-testid="assistant-action-confirm"
            disabled={busy !== null || belowMin}
            aria-describedby={belowMin ? `${action.id}-min-hint` : undefined}
            onClick={() => void run('confirm')}
            className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 border-b border-line text-[14px] font-semibold hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-60 ${action.danger ? 'text-tone-danger' : 'text-brand-dark'}`}
          >
            {busy === 'confirm' && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />
            )}
            {action.confirmLabel || 'Confirm'}
          </button>
          {action.switch && onSwitch && (
            <button
              type="button"
              data-testid="assistant-switch"
              disabled={busy !== null}
              onClick={() => void run('switch')}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 border-b border-line text-[14px] font-semibold text-ink hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
            >
              {busy === 'switch' && (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />
              )}
              {action.switch.label}
            </button>
          )}
          <button
            type="button"
            data-testid="assistant-action-cancel"
            disabled={busy !== null}
            onClick={() => void run('cancel')}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-b-lg text-[14px] font-semibold text-ink-soft hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
          >
            {busy === 'cancel' && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />
            )}
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}
