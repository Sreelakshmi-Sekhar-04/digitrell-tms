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
  onNavigate: () => void;
}

const EXPIRED_TEXT = 'This request expired — ask the assistant again.';
const DANGER_TEXT = 'This cannot be undone.';

/** Confirm card under an assistant message: all values are shown as plain text. */
export function ActionCard({ action, onPatch, onRefresh, onNavigate }: Props) {
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  // A second click in the same tick must not send twice (state is stale until the next render).
  const inFlight = useRef(false);
  // `detail` set means "no retry": the person has to change something or ask again.
  const [error, setError] = useState<{ message: string; retry?: 'confirm' | 'cancel'; detail?: string[] } | null>(null);

  const status: ActionStatus = effectiveStatus(action);
  const pending = status === 'PENDING';
  const base = `/assistant/actions/${encodeURIComponent(action.id)}`;

  async function run(kind: 'confirm' | 'cancel') {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setError(null);
    try {
      const r = await api<{ status: ActionStatus; result?: AssistantAction['result'] }>(`${base}/${kind}`, {
        method: 'POST',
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
      inFlight.current = false;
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
      className={`mt-2 ${CARD_CLASS} text-ink`}
    >
      <h4 className={`border-b border-dashed border-line-strong bg-brand-soft px-3 py-2 ${TEXT.subheading}`}>{action.title}</h4>
      <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 px-3 py-1 text-[13px] leading-snug">
        {action.lines.map((l, i) => {
          const key = /offer|amount|price|total|rate|₹/i.test(l.label + l.value);
          return (
            <div
              key={`${l.label}-${i}`}
              data-testid="assistant-action-line"
              className={`col-span-2 grid grid-cols-subgrid items-baseline py-1 ${i > 0 ? 'border-t border-line-faint' : ''} ${key ? '-mx-3 bg-brand-tint px-3' : ''}`}
            >
              <dt className="text-ink-muted">{l.label}</dt>
              <dd className={`break-words text-right ${key ? 'text-[15px] font-bold text-brand-dark' : 'font-medium'}`}>{l.value}</dd>
            </div>
          );
        })}
      </dl>
      <div className="px-3 pb-3">

      {pending && (
        <>
          {action.danger && (
            <p data-testid="assistant-action-warning" className="mt-1 text-[13px] font-semibold text-tone-danger">
              {DANGER_TEXT}
            </p>
          )}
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
        {status === 'CANCELLED' && <span className="font-semibold text-ink-muted">Cancelled</span>}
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
      </div>
    </section>
  );
}
