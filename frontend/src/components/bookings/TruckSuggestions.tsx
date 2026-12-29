import { useId } from 'react';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/Field';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { onDay } from '@/utils/availability-text.utils';
import { suggestedFleetText, suggestTrucks } from '@/utils/booking-trucks.utils';
import { rupees } from '@/utils/format.utils';
import type { RouteAvailabilityState } from '@/hooks/useRouteAvailability';
import type { SourcingMode } from '@/types/booking.types';

interface Props {
  availability: RouteAvailabilityState;
  mode: SourcingMode;
  truckType: string;
  bodyType: string;
  error?: string;
  onPick: (truckType: string) => void;
  onBodyType: (bodyType: string) => void;
  onChangeRoute: () => void;
  onSwitchMode: (mode: SourcingMode) => void;
}

const FLEET_TONE = { FREE: 'text-tone-success', NONE_FREE: 'text-tone-action', NO_TRUCK: 'text-tone-danger', UNKNOWN: 'text-ink-muted' };

/**
 * Step 3: the truck types that can be booked for this method and route, as radio cards, and an optional body type.
 * Nothing here ticks or removes a carrier. The page decides when a chosen truck is no longer suggested.
 */
export function TruckSuggestions({ availability, mode, truckType, bodyType, error, onPick, onBodyType, onChangeRoute, onSwitchMode }: Props) {
  const name = useId();
  const { bodyTypes, truckLabel } = useVehicleTypes();
  const { data, loading, refreshing } = availability;

  if (availability.error)
    return (
      <div role="alert" className="rounded-card border border-tone-danger-line bg-tone-danger-bg px-4 py-3 text-sm text-tone-danger-ink">
        <p className="font-semibold">{availability.error}</p>
        <Button size="sm" variant="secondary" className="mt-2" onClick={availability.retry}>
          Retry
        </Button>
      </div>
    );
  if (loading && !data)
    return (
      <p role="status" data-testid="availability-loading" className="rounded-card bg-brand-soft px-4 py-3 text-sm text-ink-muted">
        Finding trucks for this route…
      </p>
    );
  if (!data) return null;

  const trucks = suggestTrucks(data);
  if (!trucks.length) {
    const other = data.otherMode;
    return (
      <div
        role="status"
        data-testid="no-truck-suggestion"
        className="rounded-card border border-dashed border-line-strong bg-surface px-4 py-3.5 text-sm"
      >
        <p className="font-semibold">
          {data.message ?? `No trucks can be booked by ${mode === 'CONTRACT' ? 'contract' : 'broadcast'} on this route yet.`}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={onChangeRoute}>
            Change route
          </Button>
          {other && other.carriers > 0 && (
            <Button size="sm" variant="secondary" onClick={() => onSwitchMode(other.mode)}>
              Switch to {other.mode === 'BROADCAST' ? 'Broadcast' : 'Contract'} ({other.carriers} carrier{other.carriers === 1 ? '' : 's'})
            </Button>
          )}
        </div>
      </div>
    );
  }

  const when = onDay(data);
  return (
    <div data-testid="truck-suggestions" aria-busy={refreshing || undefined} className="flex flex-col gap-3">
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold text-ink-soft">
          Truck type
          <span aria-hidden="true" className="text-attention">
            {' '}
            *
          </span>
        </legend>
        {!data.dateChosen && <p className="mb-2 text-xs text-ink-muted">Availability is for today until you choose a pickup date.</p>}
        {refreshing && (
          <p role="status" className="mb-2 text-xs text-ink-muted">
            Updating…
          </p>
        )}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {trucks.map((t) => {
            const on = t.truckType === truckType;
            return (
              <label
                key={t.truckType}
                data-testid="truck-suggestion"
                data-truck={t.truckType}
                className={`flex min-h-[36px] touch:min-h-[44px] cursor-pointer items-start gap-3 rounded-card px-3.5 py-3 text-sm ${on ? 'border-2 border-brand bg-brand-soft' : 'border border-line-strong bg-surface'}`}
              >
                <input
                  type="radio"
                  name={name}
                  value={t.truckType}
                  checked={on}
                  onChange={() => onPick(t.truckType)}
                  className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-brand"
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span>
                    <strong>{truckLabel(t.truckType)}</strong>
                    {t.capacity && <span className="ml-1.5 text-xs text-ink-muted">{t.capacity}</span>}
                  </span>
                  <span className="text-xs text-ink-muted">
                    {t.carriers} carrier{t.carriers === 1 ? '' : 's'}
                    {t.rateFrom !== null && mode === 'CONTRACT' ? ` · from ${rupees(t.rateFrom)}` : ''}
                  </span>
                  <span className={`text-xs font-semibold ${FLEET_TONE[t.fleet]}`}>{suggestedFleetText(t, when)}</span>
                </span>
              </label>
            );
          })}
        </div>
        {error && (
          <p role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
            {error}
          </p>
        )}
      </fieldset>
      <div className="max-w-xs">
        <SelectField label="Body type" optional value={bodyType} onChange={(e) => onBodyType(e.target.value)}>
          <option value="">Any body type</option>
          {bodyTypes.map((b) => (
            <option key={b.id} value={b.name}>
              {b.name}
            </option>
          ))}
        </SelectField>
      </div>
    </div>
  );
}
