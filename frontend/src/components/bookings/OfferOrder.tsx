import { rupees } from '@/utils/format.utils';
import { RadioCards } from '@/components/ui/Choice';
import { SelectField } from '@/components/ui/Field';
import { Chip } from '@/components/ui/Chip';
import type { BookingForm, LaneInfo, SourcingMode } from '@/types/booking.types';

const NO_CONTRACT = 'No contract carriers available for this route. Please use Broadcast.';
const WINDOWS = ['2', '4', '8', '12', '24', '48'];

interface Props {
  info: LaneInfo;
  form: BookingForm;
  errors: Record<string, string>;
  set: <K extends keyof BookingForm>(k: K, v: BookingForm[K]) => void;
}

/** "How to find a carrier": Contract (pick carriers at their contract rate) or Broadcast (ask everyone to quote). */
export function OfferOrder({ info, form, errors, set }: Props) {
  const { contract, broadcast, noContractRate } = info;
  const noBroadcast = broadcast.count === 0;
  const mode = form.sourcingMode;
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
            help: noContractRate
              ? NO_CONTRACT
              : 'Offer the shipment at the contract rate to the carriers you tick. The first to accept gets it.',
            disabled: !!noContractRate,
          },
          {
            value: 'BROADCAST',
            label: 'Broadcast',
            help: noBroadcast
              ? 'No carriers can be asked for this route yet.'
              : 'Ask every eligible carrier for a price, compare the quotes and award one.',
            disabled: noBroadcast,
          },
        ]}
      />

      {mode === 'CONTRACT' && !noContractRate && (
        <fieldset className="rounded-xl bg-brand-soft px-4 py-3.5 text-sm">
          <legend className="sr-only">Carriers on contract for this route</legend>
          <p className="mb-2 text-[13px] font-semibold text-ink-soft">Tick the carriers to offer this shipment to</p>
          <ul className="flex flex-col gap-1.5">
            {contract.carriers.map((c) => {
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

      {mode === 'BROADCAST' && !noBroadcast && (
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
