import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { dateTimeIST, timeIST } from '@/utils/date.utils';
import { consignmentLine } from '@/utils/lr.utils';
import { budgetNumber, materialRowLine, prettyDay, receiverLine, weightLabel } from '@/utils/booking.utils';
import type { BookingForm, BookingPreview } from '@/types/booking.types';
import type { Address } from '@/types/master.types';

interface Props {
  form: BookingForm;
  preview: BookingPreview;
  pickup: Address;
  drop: Address;
  busy: boolean;
  onConfirm: () => void;
  onEdit: () => void;
}

type ModeKey = 'CONTRACT' | 'BROADCAST' | 'WATERFALL';

const MODE_LABEL: Record<ModeKey, string> = {
  CONTRACT: 'Contract: offered at the contract rate to the carrier you chose',
  BROADCAST: 'Broadcast: every eligible carrier is asked for a price',
  WATERFALL: 'One carrier at a time, lowest contract rate first',
};
const INTRO: Record<ModeKey, string> = {
  CONTRACT: 'Confirming offers the shipment to this carrier only, at its contract rate.',
  BROADCAST: 'Confirming asks the carriers below to quote. You compare the prices and award one.',
  WATERFALL: 'Confirming offers the shipment to the carrier with the lowest contract rate.',
};

/** The "who" rows of the review step, per mode. */
function WhoItGoesTo({ preview, ticked }: { preview: BookingPreview; ticked: boolean }) {
  if (preview.mode === 'CONTRACT')
    return (
      <>
        <dt className="text-ink-muted">Offered to</dt>
        <dd>
          <ul>
            {(preview.offeredTo ?? []).map((c) => (
              <li key={c.id}>
                <span className="font-semibold">{c.name}</span> at{' '}
                <span className="font-semibold">{rupees(c.rate)}</span>
                {preview.warnings.some((w) => w.carriers.includes(c.name)) && (
                  <span className="ml-2 text-xs font-semibold text-tone-danger">Over budget</span>
                )}
              </li>
            ))}
          </ul>
          {ticked && <span className="block text-sm text-ink-muted">Chosen for you: the only carrier on contract that can take this load.</span>}
        </dd>
      </>
    );
  if (preview.mode === 'BROADCAST')
    return (
      <>
        <dt className="text-ink-muted">Sent to</dt>
        <dd>
          <span className="font-semibold">{preview.broadcastCount} carrier{preview.broadcastCount === 1 ? '' : 's'}</span>
          {preview.contractCount ? ` (${preview.contractCount} on contract)` : ''}
          {preview.notJoined ? (
            <span className="block text-ink-muted">{preview.notJoined} not yet joined DigitRell.</span>
          ) : null}
        </dd>
      </>
    );
  const carriers = preview.carriers ?? [];
  return (
    <>
      <dt className="text-ink-muted">Offered first to</dt>
      <dd>
        <span className="font-semibold">{preview.offeredFirst?.name}</span> at{' '}
        <span className="font-semibold">{rupees(preview.offeredFirst?.rate)}</span> (contract rate)
      </dd>
      <dt className="text-ink-muted">If it passes</dt>
      <dd>
        {carriers.length > 1 ? (
          carriers
            .slice(1)
            .map((c) => `${c.name} (${rupees(c.rate)})`)
            .join(', then ')
        ) : (
          <span className="text-ink-muted">No other carrier on contract for this lane.</span>
        )}
      </dd>
    </>
  );
}

/** The review step: how the shipment is sourced, who gets it, any over-budget warning, and the answer time. */
export function BookingConfirmCard({ form, preview, pickup, drop, busy, onConfirm, onEdit }: Props) {
  const { truckLabel } = useVehicleTypes();
  const key: ModeKey = preview.mode ?? 'WATERFALL';
  const hours = preview.respondHours;
  return (
    <Card className="p-6">
      <h2 className="text-lg font-semibold">Check and confirm</h2>
      <p className="mb-4 mt-1 text-sm text-ink-muted">{INTRO[key]}</p>
      {preview.warnings.map((w) => (
        <p
          key={w.code}
          role="alert"
          className="mb-4 rounded-card border border-tone-action-line bg-tone-action-bg px-4 py-3 text-sm text-tone-action-ink"
        >
          <strong>Over budget:</strong> {w.carriers.join(', ')} {w.carriers.length > 1 ? 'are' : 'is'} above your budget
          {preview.budget != null ? ` of ${rupees(preview.budget)}` : ''}. You can still go ahead.
        </p>
      ))}
      <dl className="grid grid-cols-[110px_1fr] gap-x-4 gap-y-2.5 text-lg sm:grid-cols-[140px_1fr]">
        <dt className="text-ink-muted">Lane</dt>
        <dd className="font-semibold">
          {pickup.name}, {pickup.city} → {drop.name}, {drop.city}
        </dd>
        <dt className="text-ink-muted">Pickup date</dt>
        <dd className="font-semibold">{prettyDay(form.pickupDate)}</dd>
        {form.reportingAt && (
          <>
            <dt className="text-ink-muted">Reporting time</dt>
            <dd className="font-semibold">
              {prettyDay(form.reportingAt.slice(0, 10))}, {form.reportingAt.slice(11, 16)} at the plant
            </dd>
          </>
        )}
        {preview.expectedDeliveryAt && (
          <>
            <dt className="text-ink-muted">Expected delivery</dt>
            <dd className="font-semibold" data-testid="preview-delivery">
              {dateTimeIST(preview.expectedDeliveryAt)}
              {preview.deliverySuggested ? ' (suggested)' : ''}
            </dd>
          </>
        )}
        {form.deliveryOrderNo && (
          <>
            <dt className="text-ink-muted">Delivery order</dt>
            <dd className="font-semibold">{form.deliveryOrderNo}</dd>
          </>
        )}
        <dt className="text-ink-muted">Cargo</dt>
        <dd className="font-semibold">
          <ul>
            {form.materials.map((m, i) => (
              <li key={i}>{materialRowLine(m)}</li>
            ))}
          </ul>
          <span className="block">
            {weightLabel(form)} · {truckLabel(form.truckType)}
            {form.bodyType ? ` · ${form.bodyType} body` : ''}
            {form.oversized ? ' · Oversized' : ''}
          </span>
        </dd>
        <dt className="text-ink-muted">How</dt>
        <dd className="font-semibold" data-testid="preview-method">
          {MODE_LABEL[key]}
        </dd>
        <WhoItGoesTo preview={preview} ticked={form.carrierIds.length === 1 && form.carrierIds[0] === form.autoCarrierId} />
        {preview.availability && (
          <>
            <dt className="text-ink-muted">Free trucks</dt>
            <dd data-testid="preview-availability">{preview.availability.text}.</dd>
          </>
        )}
        {!!preview.leftOut && (
          <>
            <dt className="text-ink-muted">Left out</dt>
            <dd data-testid="preview-left-out">
              {preview.leftOut} usual {preview.leftOut === 1 ? 'carrier has' : 'carriers have'} no free truck or driver that day.
            </dd>
          </>
        )}
        {budgetNumber(form.budget) != null && (
          <>
            <dt className="text-ink-muted">Budget</dt>
            <dd className="font-semibold">{rupees(budgetNumber(form.budget))}</dd>
          </>
        )}
        <dt className="text-ink-muted">{preview.mode === 'BROADCAST' ? 'Quotes due' : 'Answer within'}</dt>
        <dd>
          {hours} hour{hours > 1 ? 's' : ''}
          {preview.mode === 'BROADCAST'
            ? ` (by ${timeIST(preview.respondBy)}).`
            : ` per carrier (first one by ${timeIST(preview.respondBy)}).`}
        </dd>
        {preview.consignment && (
          <>
            <dt className="text-ink-muted">LR terms</dt>
            <dd>{consignmentLine(preview.consignment)}</dd>
          </>
        )}
        {receiverLine(form) && (
          <>
            <dt className="text-ink-muted">Receiver</dt>
            <dd>{receiverLine(form)}</dd>
          </>
        )}
        {form.notes && (
          <>
            <dt className="text-ink-muted">Notes for carrier</dt>
            <dd>{form.notes}</dd>
          </>
        )}
      </dl>
      <div className="mt-6 flex flex-wrap gap-2.5">
        <Button onClick={onConfirm} loading={busy}>
          {preview.mode === 'BROADCAST' ? 'Confirm and request quotes' : 'Confirm and offer the shipment'}
        </Button>
        <Button variant="secondary" onClick={onEdit} disabled={busy}>
          Edit
        </Button>
      </div>
    </Card>
  );
}
