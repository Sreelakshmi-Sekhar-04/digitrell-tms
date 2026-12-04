import Link from 'next/link';
import { rupees } from '@/utils/format.utils';
import { RadioCards } from '@/components/ui/Choice';
import { SelectField } from '@/components/ui/Field';
import { Chip } from '@/components/ui/Chip';
import type { BookingForm, LaneInfo, SourcingMode } from '@/types/booking.types';

/** Empty-state lines, shared with the booking page's own check before review. */
export const NO_CONTRACT_CARRIERS = 'No contract carriers for this route yet.';
export const NO_TRUCKS = 'No trucks available for this route yet.';
const WINDOWS = ['2', '4', '8', '12', '24', '48'];

interface Props {
  /** Carriers for the chosen route; null until pickup, drop, truck type and date are chosen (or while loading). */
  info: LaneInfo | null;
  form: BookingForm;
  errors: Record<string, string>;
  set: <K extends keyof BookingForm>(k: K, v: BookingForm[K]) => void;
  /** The logistics head can add rate cards and lane carriers, so the empty state links there. */
  canEditMasters?: boolean;
  /** The carriers for a newly chosen route are loading. */
  loading?: boolean;
}

const linkCls = 'font-semibold text-brand-dark underline';

/** The panel under a method that has nobody for this route: what is missing and what to do next. */
function NoCarriers({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="rounded-xl border border-dashed border-line-strong bg-white px-4 py-3.5 text-sm">
      <p className="font-semibold">{title}</p>
      <div className="mt-1 text-ink-muted">{children}</div>
    </div>
  );
}

/**
 * "How to find a carrier": Contract (pick carriers at their contract rate) or Broadcast (ask everyone to quote).
 * Both methods are always shown and selectable; a method with nobody for this route shows an empty state
 * with the next step instead of being hidden or disabled.
 */
export function OfferOrder({ info, form, errors, set, canEditMasters, loading }: Props) {
  const ready = !!info?.ready;
  const carriers = info?.contract.carriers ?? [];
  const broadcast = info?.broadcast ?? { count: 0, contractCount: 0, notJoined: 0 };
  const noContract = ready && carriers.length === 0;
  const noBroadcast = ready && broadcast.count === 0;
  const mode = form.sourcingMode;
  const route = info?.route ? `${info.route.origin} → ${info.route.destination}, ${info.route.truckType}` : '';
  const switchTo = (m: SourcingMode, label: string) => (
    <button type="button" className={linkCls} onClick={() => set('sourcingMode', m)}>
      {label}
    </button>
  );
  const toggle = (id: string) =>
    set(
      'carrierIds',
      form.carrierIds.includes(id) ? form.carrierIds.filter((x) => x !== id) : [...form.carrierIds, id],
    );

  return (
    <section aria-label="How to find a carrier" className="flex flex-col gap-3.5">
      <RadioCards
        label="How to find a carrier"
        required
        value={mode}
        onChange={(v) => set('sourcingMode', v as SourcingMode)}
        error={errors.sourcingMode}
        options={[
          {
            value: 'CONTRACT',
            label: 'Contract',
            help: 'Offer the shipment at the contract rate to the carriers you tick. The first to accept gets it.',
          },
          {
            value: 'BROADCAST',
            label: 'Broadcast',
            help: 'Ask every eligible carrier for a price, compare the quotes and award one.',
          },
        ]}
      />

      {mode && !ready && (
        <p role="status" className="rounded-xl bg-brand-soft px-4 py-3.5 text-sm text-ink-muted">
          {loading
            ? 'Finding carriers for this route…'
            : 'Choose the pickup, drop, truck type and pickup date to see the carriers for this route.'}
        </p>
      )}

      {mode === 'CONTRACT' && noContract && (
        <NoCarriers title={NO_CONTRACT_CARRIERS}>
          No carrier has a valid contract rate for {route}.{' '}
          {!noBroadcast && <>{switchTo('BROADCAST', 'Use Broadcast')} to ask carriers for a price, or change</>}
          {noBroadcast && <>Change</>} the pickup, drop or truck type.
          {canEditMasters ? (
            <>
              {' '}
              To offer contract rates here, add a rate card in{' '}
              <Link href="/masters?tab=rate-cards" className={linkCls}>
                Master data › Rate cards
              </Link>
              .
            </>
          ) : (
            <> Your logistics head can add a rate card for this route.</>
          )}
        </NoCarriers>
      )}

      {mode === 'BROADCAST' && noBroadcast && (
        <NoCarriers title={NO_TRUCKS}>
          No carrier can be asked to quote for {route}
          {broadcast.notJoined > 0
            ? ` (${broadcast.notJoined} approved carriers have not joined DigitRell yet)`
            : ''}.{' '}
          {!noContract && <>{switchTo('CONTRACT', 'Use Contract')} to offer it at the contract rate, or change</>}
          {noContract && <>Change</>} the pickup, drop or truck type.
          {canEditMasters ? (
            <>
              {' '}
              To reach more carriers, approve them for this lane in{' '}
              <Link href="/masters?tab=lanes" className={linkCls}>
                Master data › Lanes
              </Link>
              .
            </>
          ) : (
            <> Your logistics head can approve carriers for this lane.</>
          )}
        </NoCarriers>
      )}

      {mode === 'CONTRACT' && ready && !noContract && (
        <fieldset className="rounded-xl bg-brand-soft px-4 py-3.5 text-sm">
          <legend className="sr-only">Carriers on contract for this route</legend>
          <p className="mb-2 text-[13px] font-semibold text-ink-soft">Tick the carriers to offer this shipment to</p>
          <ul className="flex flex-col gap-1.5">
            {carriers.map((c) => {
              const id = `carrier-${c.id}`;
              return (
                <li key={c.id}>
                  <label
                    htmlFor={id}
                    className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg bg-white px-3 py-2.5"
                  >
                    <input
                      id={id}
                      type="checkbox"
                      checked={form.carrierIds.includes(c.id)}
                      onChange={() => toggle(c.id)}
                      className="mt-1 h-[18px] w-[18px] shrink-0 accent-brand"
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <span className="font-semibold">{c.name}</span>
                        <span className="tabular font-semibold">{rupees(c.rate)}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                        {c.transitDays ? (
                          <span>
                            {c.transitDays} day{c.transitDays > 1 ? 's' : ''} transit
                          </span>
                        ) : null}
                        <span>{c.onTimePct != null ? `${c.onTimePct}% on time` : 'No on-time record'}</span>
                        <span>Score {c.score}</span>
                        {c.recommended && (
                          <span className="rounded-full bg-brand px-2 py-0.5 font-semibold text-white">
                            Suggested{c.reason ? `: ${c.reason}` : ''}
                          </span>
                        )}
                        {c.overBudget && <Chip tone="danger">Over budget</Chip>}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {errors.carrierIds && (
            <p role="alert" className="mt-2 text-xs font-semibold text-tone-danger">
              {errors.carrierIds}
            </p>
          )}
          {!errors.carrierIds && form.carrierIds.length === 0 && (
            <p className="mt-2 text-xs text-ink-muted">Tick at least one carrier.</p>
          )}
        </fieldset>
      )}

      {mode === 'BROADCAST' && ready && !noBroadcast && (
        <div className="rounded-xl bg-brand-soft px-4 py-3.5 text-sm">
          <p className="font-semibold">
            This request will be sent to {broadcast.count} carrier{broadcast.count > 1 ? 's' : ''}
            {broadcast.contractCount > 0 && (
              <span className="font-normal text-ink-muted"> ({broadcast.contractCount} on contract)</span>
            )}
          </p>
          {broadcast.notJoined > 0 && (
            <p className="mt-0.5 text-xs text-ink-muted">{broadcast.notJoined} not yet joined DigitRell.</p>
          )}
          <div className="mt-3 max-w-xs">
            <SelectField
              label="Quote window"
              value={form.quoteWindowHours}
              onChange={(e) => set('quoteWindowHours', e.target.value)}
              error={errors.quoteWindowHours}
              help="How long carriers have to send a price."
            >
              <option value="">Default (set in Policies)</option>
              {WINDOWS.map((h) => (
                <option key={h} value={h}>
                  {h} hours
                </option>
              ))}
            </SelectField>
          </div>
        </div>
      )}
    </section>
  );
}
