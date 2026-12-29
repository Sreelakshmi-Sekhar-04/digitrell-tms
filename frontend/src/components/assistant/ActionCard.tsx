'use client';

import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { ApiError, api } from '@/lib/api';
import { safeHref } from '@/utils/assistant.utils';
import { BTN_PRIMARY_CLASS, CARD_CLASS, TEXT, optionClass } from '@/constants/assistant.styles';
import { effectiveStatus } from '@/utils/assistant-guide.utils';
import { pickupWhen, readable } from '@/utils/assistant-talk/parse';
import { SummaryEdit } from './SummaryEdit';
import type { ActionStatus, AssistantAction, BookingEditor } from '@/types/assistant.types';

interface Props {
  action: AssistantAction;
  onPatch: (id: string, patch: Partial<AssistantAction>) => void;
  /** Reloads the stored card after "already done"; true when this card now shows its result. */
  onRefresh: (actionId: string) => Promise<boolean> | void;
  onNavigate: () => void;
  /** Switches sourcing mode (a new card replaces this one); resolves when the new card is in, rejects on failure. */
  /** Resolves to the reason when the switch is refused. */
  onSwitch?: (id: string, mode: 'BROADCAST' | 'CONTRACT') => Promise<string | void>;
  /** A booking from the guided flow: reopens its form with every answer kept (shown as Edit details in the card). */
  onEdit?: () => void;
  editDisabled?: boolean;
  /** The open booking's summary: lines edited in place and suggested values marked. */
  editor?: BookingEditor | null;
  /** The chat is working: an editable card is being prepared again, so its buttons wait for the new one. */
  locked?: boolean;
  /** The assistant's text for this message, drawn at the top of the same card. */
  lead?: ReactNode;
}

const EXPIRED_TEXT = 'This one has expired. Just ask me again and I will get it ready afresh.';
const DANGER_TEXT = 'This cannot be undone.';

const BTN = `${optionClass(false)}`;

/** The rate of a carrier line ("₹44,500 · contract rate · 2 day transit" is "₹44,500"); a line without a rate shows only the name. */
const rateOf = (detail?: string): string => {
  const first = (detail ?? '').split('·')[0]?.trim() ?? '';
  return first.startsWith('₹') ? first : '';
};
const BTN_DANGER = BTN_PRIMARY_CLASS.replace('bg-brand', '!bg-tone-danger').replace('hover:bg-brand-dark', 'hover:opacity-90');

const Spinner = () => <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" aria-hidden="true" />;

/** Confirm card under an assistant message: one white card (text, heading, lines), its buttons just below. All values are plain text. */
export function ActionCard({ action, onPatch, onRefresh, onNavigate, onSwitch, onEdit, editDisabled, editor, locked, lead }: Props) {
  // The line (or added detail) being changed in the card.
  const [editing, setEditing] = useState<string | null>(null);
  // "Add a detail" is a small link; the list opens only when it is tapped.
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<'confirm' | 'cancel' | 'switch' | null>(null);
  // A second click in the same tick must not send twice (state is stale until the next render).
  const inFlight = useRef(false);
  // `detail` set means "no retry": the person has to change something or ask again.
  const [error, setError] = useState<{ message: string; retry?: 'confirm' | 'cancel' | 'switch'; detail?: string[]; edit?: boolean } | null>(null);

  const select = action.select;
  const [picked, setPicked] = useState<string[]>(() => (select ? select.options.filter((o) => o.selected).map((o) => o.id) : []));
  const pick = (ids: string[]) => {
    setPicked(ids);
    if (select) editor?.onUnticked?.(select.options.filter((o) => !ids.includes(o.id)).map((o) => o.id));
  };
  const belowMin = !!select && picked.length < select.min;

  const status: ActionStatus = effectiveStatus(action);
  const pending = status === 'PENDING';
  const waiting = busy !== null || (!!editor && !!locked);
  const editable = !!editor && pending && busy === null;
  const extraSpec = editing?.startsWith('+') ? (editor?.extras.find((x) => x.key === editing.slice(1)) ?? null) : null;
  const booking = action.kind === 'CREATE_BOOKING';
  const base = `/assistant/actions/${encodeURIComponent(action.id)}`;

  async function run(kind: 'confirm' | 'cancel' | 'switch') {
    if (busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'switch') {
        if (!action.switch || !onSwitch) return;
        try {
          const why = await onSwitch(action.id, action.switch.mode);
          if (why) setError({ message: why, detail: [] });
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            if (e.body.code === 'ACTION_EXPIRED') onPatch(action.id, { status: 'EXPIRED' });
            else if (e.body.code === 'ACTION_STALE') setError({ message: e.body.message, detail: [] });
            else void onRefresh(action.id);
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
        else if (e.body.code === 'ACTION_ALREADY_DONE') {
          // A lost answer, then Try again: the server already did it. Show what it did (the booked reference).
          const shown = await onRefresh(action.id);
          if (shown === false)
            setError({ message: 'This was already done, but its result could not be loaded just now. Try again in a moment.', retry: kind });
        } else if (e.body.code === 'ACTION_STALE') setError({ message: e.body.message, detail: [] });
        // Any other refusal (the offer closed, the shipment moved on) is a rule of the app: say it, never hide it.
        else setError({ message: e.body.message || 'This can no longer be done.', detail: [], edit: true });
      } else if (e instanceof ApiError && e.status === 400) {
        setError({
          message: onEdit ? 'A few details need a change.' : 'Ask me to change these details.',
          retry: kind,
          edit: true,
          detail: e.body.fields ? Object.values(e.body.fields) : e.body.message ? [e.body.message] : [],
        });
      } else if (e instanceof ApiError && e.status === 403) {
        setError({ message: e.body.message || "You don't have permission to do this.", detail: [] });
      } else {
        setError({ message: "That didn't go through. Please try once more.", retry: kind });
      }
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  const detailOnly = error?.detail !== undefined;
  const editBtn = (testId?: string) =>
    onEdit && (
      <button type="button" className={BTN} data-testid={testId} disabled={waiting || editDisabled} onClick={onEdit}>
        <span aria-hidden="true" className="deco" data-icon="✏️" />
        Edit details
      </button>
    );
  const tripId = action.result?.tripId ?? action.tripId;
  const tripNumber = action.result?.tripNumber ?? action.tripNumber;
  const resultHref = safeHref(action.result?.href) ?? (tripId ? `/shipments/${encodeURIComponent(tripId)}` : null);
  const headEmoji = action.kind === 'CREATE_BOOKING' ? '🚚' : action.danger ? '⚠️' : /award/i.test(action.title) ? '🏆' : /deliver|pod/i.test(action.title) ? '📄' : /accept|approve/i.test(action.title) ? '✅' : '📋';

  return (
    <section
      data-testid="assistant-action-card"
      data-status={status}
      aria-label={action.title}
      className={`flex w-full min-w-0 flex-col items-start gap-1.5 text-ink ${action.superseded ? 'opacity-70' : ''}`}
    >
      <div className={`flex w-full flex-col gap-1.5 ${CARD_CLASS} ${TEXT.body}`}>
        <h4 className={`break-words ${TEXT.heading}`}>
          <span aria-hidden="true">{headEmoji} </span>
          {action.title}
        </h4>
        {lead}
        {(action.lines.length > 0 || select) && <hr className="border-0 border-t border-dashed border-line-strong" />}
        <dl className={`flex flex-col gap-0.5 ${TEXT.support} text-ink-soft`}>
          {action.lines.map((l, i) => {
            const key = /\b(offer|amount|price|total|rate)\b/i.test(l.label) || /^₹/.test(l.value);
            const quiet = !key && /check truck|availability/i.test(l.label);
            const spec = editable ? editor!.rowFor(l.label) : null;
            // One pickup line for the day and time, e.g. "Pickup time: Sat, 19 Dec, 9:00 am".
            const when = booking && l.label === 'Pickup date';
            const shownLabel = when ? 'Pickup time' : l.label;
            const delivery = booking && l.label === 'Expected delivery';
            const shownValue = when
              ? pickupWhen(l.value.replace(/\s*\(default time\)\s*$/, ''))
              : delivery
                ? `${pickupWhen(l.value)}${l.value.endsWith('(suggested)') ? ' (suggested)' : ''}`
                : readable(l.value);
            if (spec && editing === l.label)
              return (
                <SummaryEdit
                  key={`${l.label}-${i}-edit`}
                  spec={spec}
                  onCancel={() => setEditing(null)}
                  onSave={(v, a, b) => editor!.save(spec.key, v, a, b)}
                />
              );
            return (
              <div key={`${l.label}-${i}`} data-testid="assistant-action-line" data-label={shownLabel} className="break-words">
                <dt className={`inline font-semibold ${quiet ? 'text-ink-soft' : 'text-ink'}`}>{shownLabel}: </dt>
                <dd className={`inline ${key ? 'font-bold text-ink' : quiet ? 'text-[12.5px] text-ink-muted' : ''}`}>
                  {spec ? (
                    <button
                      type="button"
                      data-testid="summary-edit"
                      data-key={spec.key}
                      aria-label={`Change ${shownLabel.toLowerCase()}, now ${shownValue}`}
                      disabled={editing !== null}
                      onClick={() => setEditing(l.label)}
                      className="-my-2.5 inline-block max-w-full cursor-pointer rounded-sm py-2.5 text-left align-baseline underline decoration-line-strong decoration-dotted underline-offset-[3px] hover:text-brand-dark hover:decoration-brand focus-visible:text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:opacity-60 sm:-my-1 sm:py-1 [@media(pointer:coarse)]:-my-3 [@media(pointer:coarse)]:py-3"
                    >
                      {shownValue}
                    </button>
                  ) : (
                    shownValue
                  )}
                </dd>
              </div>
            );
          })}
          {editable && extraSpec && <SummaryEdit spec={extraSpec} onCancel={() => setEditing(null)} onSave={(v, a, b) => editor!.save(extraSpec.key, v, a, b)} />}
        </dl>
        {editable && editor!.extras.length > 0 && editing === null && !adding && (
          <button
            type="button"
            data-testid="summary-add-link"
            onClick={() => setAdding(true)}
            className="-mt-0.5 inline-flex min-h-[28px] items-center self-start rounded-sm text-[12.5px] font-semibold text-brand-dark underline decoration-dotted underline-offset-[3px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[44px]"
          >
            Add a detail (budget, notes…)
          </button>
        )}
        {editable && editor!.extras.length > 0 && editing === null && adding && (
          <div>
            <label className="sr-only" htmlFor={`add-detail-${action.id}`}>
              Add a detail
            </label>
            <select
              id={`add-detail-${action.id}`}
              data-testid="summary-add"
              autoFocus
              value=""
              onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}
              onChange={(e) => {
                if (!e.target.value) return;
                setAdding(false);
                setEditing(`+${e.target.value}`);
              }}
              className="h-8 max-w-full rounded-btn border border-dashed border-line-strong bg-white px-2 text-[12.5px] text-brand-dark [@media(pointer:coarse)]:h-11"
            >
              <option value="">Choose a detail…</option>
              {editor!.extras.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {select && (
          <fieldset className="min-w-0 border-0 p-0" disabled={!pending || waiting}>
            <legend className="sr-only">{select.label}</legend>
            <div className="flex items-center justify-between gap-2">
              <span aria-hidden="true" className={TEXT.subheading}>
                {select.label}
              </span>
              {pending && !select.single && (
                <button
                  type="button"
                  data-testid="assistant-select-all"
                  onClick={() => pick(picked.length === select.options.length ? [] : select.options.map((o) => o.id))}
                  className="inline-flex min-h-[32px] items-center rounded-btn px-2 text-[13px] font-semibold text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand [@media(pointer:coarse)]:min-h-[44px]"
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
                        className={`flex min-h-[36px] w-full items-start gap-2.5 py-1.5 ${TEXT.support} [@media(pointer:coarse)]:min-h-[44px] ${pending ? 'cursor-pointer' : ''}`}
                      >
                        <input
                          type={select.single ? 'radio' : 'checkbox'}
                          name={select.single ? `${action.id}-carrier` : undefined}
                          checked={picked.includes(o.id)}
                          disabled={!pending}
                          aria-describedby={o.note && (!booking || o.warn) ? noteId : undefined}
                          onChange={(e) => pick(select.single ? [o.id] : e.target.checked ? [...picked, o.id] : picked.filter((x) => x !== o.id))}
                          className="mt-0.5 h-5 w-5 shrink-0 accent-[#0F766E]"
                        />
                        <span className="min-w-0 flex-1 break-words">
                          {!booking && o.warn && <span aria-hidden="true">⚠️ </span>}
                          <strong className="font-semibold text-ink">{o.name}</strong>
                          {booking ? (
                            rateOf(o.detail) && <span className="text-ink-soft" data-testid="assistant-carrier-rate"> · {rateOf(o.detail)}</span>
                          ) : (
                            o.detail && <span className="text-ink-soft"> · {o.detail}</span>
                          )}
                          {booking && o.left && (
                            <span className="text-ink-soft" data-testid="assistant-carrier-left"> · {o.left}</span>
                          )}
                          {booking && o.warn && o.note && (
                            <span id={noteId} data-testid="assistant-carrier-warning" className="block font-medium text-attention">
                              <span aria-hidden="true">⚠️ </span>
                              <span className="sr-only">Warning: </span>
                              {o.note}
                            </span>
                          )}
                          {!booking &&
                            o.note &&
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
            <p data-testid="assistant-select-count" className={`${TEXT.small} text-ink-muted`}>
              {select.single
                ? status === 'CONFIRMED'
                  ? 'Offered to this carrier only'
                  : 'Only the carrier you choose gets the enquiry.'
                : status === 'CONFIRMED'
                  ? `Sent to ${picked.length} of ${select.options.length}`
                  : `${picked.length} of ${select.options.length} selected`}
            </p>
          </fieldset>
        )}

        {pending && action.danger && (
          <p data-testid="assistant-action-warning" className={`${TEXT.support} font-semibold text-tone-danger`}>
            <span aria-hidden="true">⚠️ </span>
            {DANGER_TEXT}
          </p>
        )}
        {pending && (
          <p className={`${TEXT.small} text-ink-muted`}>
            <span aria-hidden="true">⏱ </span>
            Please confirm within 15 minutes
          </p>
        )}

        <div aria-live="polite" role="status" className={`${TEXT.support} empty:hidden`}>
          {status === 'CONFIRMED' && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-bold text-ink" data-testid="assistant-action-result">
                <span aria-hidden="true">✅ </span>
                {action.result?.message ?? (tripNumber ? 'All done, booked' : 'All done')}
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
                  className={BTN}
                >
                  {action.kind === 'CREATE_BOOKING' ? 'View shipment' : 'View'}
                </Link>
              )}
            </div>
          )}
          {status === 'CANCELLED' && !action.superseded && (
            <span className="font-bold text-ink-soft">
              <span aria-hidden="true">🚫 </span>Cancelled. Nothing was changed.
            </span>
          )}
          {action.superseded && (
            <span data-testid="assistant-action-superseded" className={`${TEXT.small} text-ink-muted`}>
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
          <div role="alert" data-testid="assistant-action-error" className={`rounded-btn bg-tone-danger-bg px-3 py-2 ${TEXT.support} text-tone-danger`}>
            <p>{error.message}</p>
            {error.detail && error.detail.length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {error.detail.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
            {(!detailOnly || (onEdit && error.edit)) && (
              <div className="mt-2 flex flex-wrap gap-2">
                {!detailOnly && (
                  <button type="button" className={BTN} onClick={() => void run(error.retry ?? 'confirm')}>
                    <span aria-hidden="true" className="deco" data-icon="🔄" />
                    Try again
                  </button>
                )}
                {/* A refused or out-of-date booking is fixed by changing it, not by asking the assistant. */}
                {detailOnly && error.edit && editBtn()}
              </div>
            )}
          </div>
        )}
      </div>

      {pending && (
        <div className="flex flex-col gap-1">
          {belowMin && (
            <p id={`${action.id}-min-hint`} data-testid="assistant-select-hint" className={`${TEXT.small} text-ink-muted`}>
              Pick at least one carrier
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="assistant-action-confirm"
              disabled={waiting || belowMin}
              aria-describedby={belowMin ? `${action.id}-min-hint` : undefined}
              onClick={() => void run('confirm')}
              className={action.danger ? BTN_DANGER : BTN_PRIMARY_CLASS}
            >
              {busy === 'confirm' ? <Spinner /> : <span aria-hidden="true" className="deco" data-icon="✅" />}
              {action.confirmLabel || 'Confirm'}
            </button>
            {editBtn('assistant-action-edit')}
            {action.switch && onSwitch && (
              <button type="button" data-testid="assistant-switch" disabled={waiting} onClick={() => void run('switch')} className={BTN}>
                {busy === 'switch' ? <Spinner /> : <span aria-hidden="true" className="deco" data-icon="🔁" />}
                {action.switch.label}
              </button>
            )}
            <button type="button" data-testid="assistant-action-cancel" disabled={waiting} onClick={() => void run('cancel')} className={BTN}>
              {busy === 'cancel' ? <Spinner /> : <span aria-hidden="true" className="deco" data-icon="✖️" />}
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
