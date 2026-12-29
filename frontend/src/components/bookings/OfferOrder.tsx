import Link from 'next/link';
import { rupees } from '@/utils/format.utils';
import { SelectField } from '@/components/ui/Field';
import { Chip } from '@/components/ui/Chip';
import { fleetText, onDay } from '@/utils/availability-text.utils';
import type {
  BookingForm,
  CapacityLimit,
  CarrierCapacity,
  ContractSummary,
  LaneInfo,
  RouteAvailabilityData,
  SourcingMode,
} from '@/types/booking.types';

/** Empty-state lines, shared with the booking page's own check before review. */
export const NO_CONTRACT_CARRIERS = 'No contract carriers for this route yet.';
export const NO_TRUCKS = 'No trucks available for this route yet.';
const WINDOWS = ['2', '4', '8', '12', '24', '48'];

/** A ticked contract that has no rate for the chosen truck type, route and day: the booking cannot go ahead with it. */
export function noRateMessage(name: string, truckType: string) {
  return `${name} has no contract rate for ${truckType} on this route and date. Untick it, or choose another truck type.`;
}

const PERIOD_WORD: Record<string, string> = { DAILY: 'today', WEEKLY: 'this week', MONTHLY: 'this month' };
const unitWord = (unit: string, n: number) =>
  unit === 'SHIPMENTS' ? (n === 1 ? 'shipment' : 'shipments') : n === 1 ? 'truck' : 'trucks';

/** A ticked contract carrier whose capacity commitment for the period is used up: it is not offered. */
export function capacityFullMessage(name: string, c: CarrierCapacity) {
  if (c.source === 'TOTAL')
    return `${name} has used its monthly shipment limit (${c.allocated} of ${c.committed} shipments). Untick it, or choose another carrier.`;
  return `${name} has used its capacity commitment for ${PERIOD_WORD[c.period] ?? 'this period'} (${c.allocated} of ${c.committed} ${unitWord(c.unit, c.committed)}). Untick it, or choose another carrier.`;
}

/** "3 of 5 trucks left this week" for a contract carrier with a commitment. */
function capacityText(c: CapacityLimit) {
  const when = PERIOD_WORD[c.period] ?? 'this period';
  if (c.extra) return `Commitment of ${c.committed} ${unitWord(c.unit, c.committed)} used ${when}; extra allowed`;
  const waiting = c.openOffers ? ` (${c.openOffers} ${c.openOffers === 1 ? 'offer' : 'offers'} waiting, counted once accepted)` : '';
  return `${c.remaining} of ${c.committed} ${unitWord(c.unit, c.committed)} left ${when}${waiting}`;
}

interface Props {
  mode: SourcingMode;
  /** Rates for the chosen route, truck type and day; null until all are chosen (or while loading). */
  info: LaneInfo | null;
  /** Contracts, to name a ticked carrier that has no rate here. */
  contracts: ContractSummary[] | null;
  /** Free trucks for the same route; used for the free-truck line. */
  availability: RouteAvailabilityData | null;
  form: BookingForm;
  errors: Record<string, string>;
  set: <K extends keyof BookingForm>(k: K, v: BookingForm[K]) => void;
  /** The logistics head can add rate cards and lane carriers, so the empty state links there. */
  canEditMasters?: boolean;
  /** The rates for a newly chosen route are loading. */
  loading?: boolean;
}

const linkCls = 'font-semibold text-brand-dark underline';

/** Free-truck line for one carrier and the truck type chosen on the form, from the route availability. */
function fleetLine(data: RouteAvailabilityData | null, carrierId: string, truckType: string) {
  if (!data || !truckType) return null;
  const c = [...data.carriers, ...data.otherContracts].find((x) => x.id === carrierId);
  const t = c?.trucks.find((x) => x.truckType === truckType);
  return t ? fleetText(t, onDay(data)) : null;
}

/**
 * Step 4's carriers. CONTRACT: only carriers with a contract rate for this route, truck and day, to tick here.
 * BROADCAST: how many will be asked and the quote window. Nothing is ticked for the shipper.
 */
export function OfferOrder({ mode, info, contracts, availability, form, errors, set, canEditMasters, loading }: Props) {
  const ready = !!info?.ready;
  const carriers = info?.contract.carriers ?? [];
  const broadcast = info?.broadcast ?? { count: 0, contractCount: 0, notJoined: 0 };
  const route = info?.route ? `${info.route.origin} → ${info.route.destination}, ${info.route.truckType}` : '';
  // A contract enquiry goes to one carrier only: choosing one replaces the last choice.
  const choose = (id: string) => set('carrierIds', [id]);
  const nameOf = (id: string) => contracts?.find((c) => c.carrierId === id)?.carrierName ?? 'This carrier';

  if (!ready)
    return (
      <div className="flex flex-col gap-3.5">
        <p
          role="status"
          data-testid="offer-wait"
          className="rounded-card bg-brand-soft px-4 py-3.5 text-sm text-ink-muted"
        >
          {!form.pickupDate
            ? 'The carriers appear once you choose the pickup date.'
            : loading
              ? 'Finding carriers and rates for this route…'
              : 'Could not load the carriers for this route. Change the pickup date or truck type to try again.'}
        </p>
        {mode === 'CONTRACT' && form.carrierIds.length > 0 && (
          <p className="text-sm text-ink-muted">Chosen: {form.carrierIds.map(nameOf).join(', ')}.</p>
        )}
      </div>
    );

  if (mode === 'BROADCAST') {
    const free = availability?.carriers.filter((c) =>
      c.trucks.some((t) => t.truckType === form.truckType && t.fleet === 'FREE'),
    ).length;
    return (
      <div className="flex flex-col gap-3.5">
        {broadcast.count === 0 ? (
          <div
            role="status"
            className="rounded-card border border-dashed border-line-strong bg-surface px-4 py-3.5 text-sm"
          >
            <p className="font-semibold">{NO_TRUCKS}</p>
            <p className="mt-1 text-ink-muted">
              No carrier can be asked to quote for {route}
              {broadcast.notJoined > 0
                ? ` (${broadcast.notJoined} approved carriers have not joined DigitRell yet)`
                : ''}
              . Change the pickup, drop or truck type, or use Contract.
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
            </p>
          </div>
        ) : (
          <div className="rounded-card bg-brand-soft px-4 py-3.5 text-sm">
            <p className="font-semibold">
              This request will be sent to {broadcast.count} carrier{broadcast.count > 1 ? 's' : ''}
              {broadcast.contractCount > 0 && (
                <span className="font-normal text-ink-muted"> ({broadcast.contractCount} on contract)</span>
              )}
            </p>
            {broadcast.notJoined > 0 && (
              <p className="mt-0.5 text-xs text-ink-muted">{broadcast.notJoined} not yet joined DigitRell.</p>
            )}
            {availability && free !== undefined && (
              <p data-testid="broadcast-free" className="mt-0.5 text-xs text-ink-muted">
                {free === 0
                  ? `No free ${form.truckType} known ${onDay(availability)}: the carrier confirms the truck.`
                  : `${free} of them ${free === 1 ? 'has' : 'have'} a free ${form.truckType} ${onDay(availability)}.`}
              </p>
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
      </div>
    );
  }

  // CONTRACT: the ticked ones first (a problem row when there is no rate), then other contracts that cover this.
  const rated = new Map(carriers.map((c) => [c.id, c]));
  const full = new Map((info?.contract.full ?? []).map((c) => [c.id, c]));
  const rows = [...form.carrierIds, ...carriers.map((c) => c.id).filter((id) => !form.carrierIds.includes(id))];
  return (
    <fieldset className="rounded-card bg-brand-soft px-4 py-3.5 text-sm">
      <legend className="sr-only">Carriers on contract for this route</legend>
      <p className="mb-2 text-sm font-semibold text-ink-soft">
        Tick the carriers to offer this shipment to, at their contract rate for {route} on this date
      </p>
      {carriers.length === 0 && info?.noCapacity && (
        <p role="status" data-testid="no-capacity" className="mb-2 text-sm text-ink-muted">
          {info.message}
        </p>
      )}
      {carriers.length > 0 && full.size > 0 && (
        <p role="status" data-testid="capacity-full" className="mb-2 text-sm text-ink-muted">
          Not offered, capacity used up: {[...full.values()].map((c) => c.name).join(', ')}.
        </p>
      )}
      {carriers.length === 0 && !info?.noCapacity && (
        <p role="status" className="mb-2 text-sm text-ink-muted">
          {NO_CONTRACT_CARRIERS} No carrier has a valid contract rate for {route}.
          {canEditMasters ? (
            <>
              {' '}
              Add a rate card in{' '}
              <Link href="/masters?tab=rate-cards" className={linkCls}>
                Master data › Rate cards
              </Link>
              .
            </>
          ) : (
            <> Your logistics head can add a rate card for this route.</>
          )}
        </p>
      )}
      <ul className="flex flex-col gap-1.5">
        {rows.map((id) => {
          const c = rated.get(id);
          const ticked = form.carrierIds.includes(id);
          const cid = `carrier-${id}`;
          const free = fleetLine(availability, id, form.truckType);
          return (
            <li key={id} data-testid="finalize-carrier">
              <label
                htmlFor={cid}
                className={`flex min-h-[36px] touch:min-h-[44px] cursor-pointer items-start gap-3 rounded-btn bg-surface px-3 py-2.5 ${!c ? 'border border-tone-danger-line' : ''}`}
              >
                <input
                  id={cid}
                  type="radio"
                  name="contract-carrier"
                  checked={ticked}
                  onChange={() => choose(id)}
                  className="mt-1 h-[18px] w-[18px] shrink-0 accent-brand"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="font-semibold">{c?.name ?? nameOf(id)}</span>
                    {c && <span className="tabular font-semibold">{rupees(c.rate)}</span>}
                  </span>
                  {c ? (
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                      {c.transitDays ? (
                        <span>
                          {c.transitDays} day{c.transitDays > 1 ? 's' : ''} transit
                        </span>
                      ) : null}
                      <span data-testid="carrier-ontime">{c.onTimeText}</span>
                      {c.recommended && (
                        <span className="rounded-full bg-brand px-2 py-0.5 font-semibold text-white">
                          Suggested{c.reason ? `: ${c.reason}` : ''}
                        </span>
                      )}
                      {c.overBudget && <Chip tone="danger">Over budget</Chip>}
                      {c.capacity && (
                        <span
                          data-testid="carrier-capacity"
                          className={(c.capacity.monthly ?? c.capacity).extra ? 'font-semibold text-ink-soft' : ''}
                        >
                          {capacityText(c.capacity.monthly ?? c.capacity)}
                        </span>
                      )}
                      {c.capacity?.monthly && c.capacity.route && c.capacity.source === 'ROUTE' && (
                        <span data-testid="carrier-route-capacity" className="font-semibold text-ink-soft">
                          Route limit: {capacityText(c.capacity.route)}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span role="alert" data-testid="no-rate-problem" className="text-xs font-semibold text-tone-danger">
                      {full.has(id)
                        ? capacityFullMessage(full.get(id)!.name, full.get(id)!.capacity)
                        : noRateMessage(nameOf(id), form.truckType)}
                    </span>
                  )}
                  {ticked && form.autoCarrierId === id && carriers.length === 1 && (
                    <span data-testid="auto-ticked" className="text-xs text-ink-muted">
                      Ticked for you: the only carrier on contract that can take this load. Untick to leave it out.
                    </span>
                  )}
                  {c?.history && c.history.warnings.length > 0 && (
                    <span className="flex flex-col gap-0.5 text-xs font-medium text-attention">
                      {c.history.warnings.map((w) => (
                        <span key={w.code} data-testid="carrier-warning">
                          <span aria-hidden="true">⚠ </span>
                          <span className="sr-only">Warning: </span>
                          {w.text}
                        </span>
                      ))}
                    </span>
                  )}
                  {c?.history && c.history.shipments === 0 && (
                    <span data-testid="carrier-no-history" className="text-xs text-ink-muted">
                      No history with you yet
                    </span>
                  )}
                  {free && c && <span className="text-xs font-semibold text-ink-soft">{free}</span>}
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
    </fieldset>
  );
}
