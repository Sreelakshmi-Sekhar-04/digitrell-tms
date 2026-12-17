'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { ApiError, api } from '@/lib/api';
import { safeHref } from '@/utils/assistant.utils';
import { Button } from '@/components/ui/Button';
import { pillClass } from './SuggestionChips';
import type { ActionStatus, AssistantAction } from '@/types/assistant.types';

interface Props {
  action: AssistantAction;
  onPatch: (id: string, patch: Partial<AssistantAction>) => void;
  onRefresh: () => void;
  /** Switches sourcing mode; resolves once the new card is appended, rejects on failure. */
  onSwitch?: (id: string, mode: 'BROADCAST' | 'CONTRACT') => Promise<void>;
  onNavigate: () => void;
  /** The assistant's text for this message, drawn inside the same card. */
  lead?: ReactNode;
}

const EXPIRED_TEXT = 'This request expired — ask the assistant again.';
const DANGER_TEXT = 'This cannot be undone.';

/** Confirm card under an assistant message: all values are shown as plain text. */
export function ActionCard({ action, onPatch, onRefresh, onSwitch, onNavigate, lead }: Props) {
  const [busy, setBusy] = useState<'confirm' | 'cancel' | 'switch' | null>(null);
  const busyRef = useRef(false);
  // `detail` set means "no retry": the person has to change something or ask again.
  const [error, setError] = useState<{ message: string; retry?: 'confirm' | 'cancel' | 'switch'; detail?: string[] } | null>(null);

  const select = action.select;
  const [picked, setPicked] = useState<string[]>(() => (select ? select.options.filter((o) => o.selected).map((o) => o.id) : []));
  const belowMin = !!select && picked.length < select.min;

  const expiredByClock = action.status === 'PENDING' && Date.parse(action.expiresAt) <= Date.now();
  const status: ActionStatus = expiredByClock ? 'EXPIRED' : action.status;
  const pending = status === 'PENDING';
  const base = `/assistant/actions/${encodeURIComponent(action.id)}`;

  async function run(kind: 'confirm' | 'cancel' | 'switch') {
    if (busyRef.current) return;
    busyRef.current = true;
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
        else if (e.body.code === 'ACTION_STALE') setError({ message: e.body.message, detail: [] });
        else onRefresh();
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
      busyRef.current = false;
      setBusy(null);
    }
  }

  const detailOnly = error?.detail !== undefined;
  const tripId = action.result?.tripId ?? action.tripId;
  const tripNumber = action.result?.tripNumber ?? action.tripNumber;
  const resultHref = safeHref(action.result?.href) ?? (tripId ? `/shipments/${encodeURIComponent(tripId)}` : null);

  const spinner = <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />;
  const headEmoji = action.kind === 'CREATE_BOOKING' ? '🚚' : action.danger ? '⚠️' : /award/i.test(action.title) ? '🏆' : /deliver|pod/i.test(action.title) ? '📄' : /accept|approve/i.test(action.title) ? '✅' : '📋';

  return (
    <section
      data-testid="assistant-action-card"
      data-status={status}
      aria-label={action.title}
      className={`flex w-full min-w-0 max-w-[min(100%,440px)] flex-col items-start gap-1.5 text-ink ${action.superseded ? 'opacity-70' : ''}`}
    >
      <div className="flex w-full min-w-0 flex-col gap-2 rounded-card border border-line bg-white px-3.5 py-3 text-[13.5px] leading-snug">
        <h4 className="break-words text-[14px] font-bold">
          <span aria-hidden="true">{headEmoji} </span>
          {action.title}
        </h4>
        {lead}
        {(action.lines.length > 0 || select) && <hr className="border-0 border-t border-dashed border-line-strong" />}
        <dl className="flex flex-col gap-0.5 text-[13px] text-ink-soft">
          {action.lines.map((l, i) => {
            const key = /\b(offer|amount|price|total|rate)\b/i.test(l.label) || /^₹/.test(l.value);
            return (
              <div key={`${l.label}-${i}`} data-testid="assistant-action-line" className="break-words">
                <dt className="inline font-semibold text-ink">{l.label}: </dt>
                <dd className={`inline ${key ? 'font-bold text-ink' : ''}`}>{l.value}</dd>
              </div>
            );
          })}
        </dl>
        {select && (
          <fieldset className="min-w-0 border-0 p-0" disabled={!pending || busy !== null}>
            <legend className="sr-only">{select.label}</legend>
            <div className="flex items-center justify-between gap-2">
              <span aria-hidden="true" className="text-[13px] font-bold">{select.label}</span>
              {pending && (
                <button
                  type="button"
                  data-testid="assistant-select-all"
                  onClick={() => setPicked(picked.length === select.options.length ? [] : select.options.map((o) => o.id))}
                  className="inline-flex min-h-[44px] items-center rounded-btn px-2 text-[13px] font-semibold text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand lg:min-h-[32px]"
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
                    <li key={o.id}>
                      <label
                        data-testid="assistant-carrier-option"
                        className={`flex min-h-[44px] w-full items-start gap-2.5 py-1.5 text-[13px] lg:min-h-[36px] ${pending ? 'cursor-pointer' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={picked.includes(o.id)}
                          disabled={!pending}
                          aria-describedby={o.note ? noteId : undefined}
                          onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.id] : p.filter((x) => x !== o.id)))}
                          className="mt-0.5 h-5 w-5 shrink-0 accent-[#0F766E]"
                        />
                        <span className="min-w-0 flex-1 break-words">
                          {o.warn && <span aria-hidden="true">⚠️ </span>}
                          <strong className="font-semibold text-ink">{o.name}</strong>
                          {o.detail && <span className="text-ink-soft"> · {o.detail}</span>}
                          {o.note &&
                            (o.warn ? (
                              <span id={noteId} data-testid="assistant-carrier-warning" className="font-medium text-attention">
                                {' · '}
                                <span className="sr-only">Warning: </span>
                                {o.note}
                              </span>
                            ) : (
                              <span id={noteId} className="text-ink-muted">
                                {' · '}
                                {o.note}
                              </span>
                            ))}
                        </span>
                      </label>
                    </li>
                  );
                })}
            </ul>
            <p data-testid="assistant-select-count" className="text-[12px] text-ink-muted">
              {pending ? `${picked.length} of ${select.options.length} selected` : `Sent to ${picked.length} of ${select.options.length}`}
            </p>
          </fieldset>
        )}

        {pending && (
          <>
            {action.danger && (
              <p data-testid="assistant-action-warning" className="text-[13px] font-semibold text-tone-danger">
                <span aria-hidden="true">⚠️ </span>
                {DANGER_TEXT}
              </p>
            )}
            <p className="text-[12px] text-ink-muted">
              <span aria-hidden="true">⏱ </span>
              Confirm within 15 min
            </p>
          </>
        )}

        <div aria-live="polite" role="status" className="text-[13.5px] empty:hidden">
          {status === 'CONFIRMED' && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-bold" data-testid="assistant-action-result">
                <span aria-hidden="true">✅ </span>
                {action.result?.message ?? (tripNumber ? 'Booked' : 'Done')}
                {!action.result?.message && tripNumber && (
                  <>
                    {' '}
                    <Link href={resultHref ?? '#'} onClick={onNavigate} data-testid="assistant-action-result-link" className="text-brand-dark underline">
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
                  className={pillClass(false)}
                >
                  {action.kind === 'CREATE_BOOKING' ? 'View shipment' : 'View'}
                </Link>
              )}
            </div>
          )}
          {status === 'CANCELLED' && !action.superseded && (
            <span className="font-bold text-ink-soft">
              <span aria-hidden="true">🚫 </span>Cancelled
            </span>
          )}
          {action.superseded && (
            <span data-testid="assistant-action-superseded" className="text-[12.5px] text-ink-muted">
              Replaced below
            </span>
          )}
          {status === 'EXPIRED' && (
            <span className="font-bold text-tone-danger">
              <span aria-hidden="true">⏰ </span>
              {EXPIRED_TEXT}
            </span>
          )}
        </div>

        {error && pending && (
          <div role="alert" data-testid="assistant-action-error" className="rounded-btn bg-tone-danger-bg px-3 py-2 text-[13px] text-tone-danger">
            <p>{error.message}</p>
            {error.detail && error.detail.length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {error.detail.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
            {!detailOnly && (
              <Button variant="secondary" className="mt-2" onClick={() => void run(error.retry ?? 'confirm')}>
                Try again
              </Button>
            )}
          </div>
        )}
      </div>

      {pending && (
        <div className="flex flex-col gap-1.5">
          {belowMin && (
            <p id={`${action.id}-min-hint`} data-testid="assistant-select-hint" className="text-[12px] text-ink-muted">
              Pick at least one carrier
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              data-testid="assistant-action-confirm"
              disabled={busy !== null || belowMin}
              aria-describedby={belowMin ? `${action.id}-min-hint` : undefined}
              onClick={() => void run('confirm')}
              className={action.danger ? pillClass(true).replace('border-brand bg-brand', 'border-tone-danger bg-tone-danger').replace('hover:bg-brand-dark', 'hover:opacity-90') : pillClass(true)}
            >
              {busy === 'confirm' ? spinner : <span aria-hidden="true">✅</span>}
              {action.confirmLabel || 'Confirm'}
            </button>
            {action.switch && onSwitch && (
              <button type="button" data-testid="assistant-switch" disabled={busy !== null} onClick={() => void run('switch')} className={pillClass(false)}>
                {busy === 'switch' ? spinner : <span aria-hidden="true">🔁</span>}
                {action.switch.label}
              </button>
            )}
            <button type="button" data-testid="assistant-action-cancel" disabled={busy !== null} onClick={() => void run('cancel')} className={pillClass(false)}>
              {busy === 'cancel' ? spinner : <span aria-hidden="true">✖️</span>}
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
