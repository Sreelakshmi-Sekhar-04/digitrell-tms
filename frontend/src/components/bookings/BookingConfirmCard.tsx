import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { timeIST } from '@/utils/date.utils';
import { prettyDay, receiverLine } from '@/utils/booking.utils';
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

/** The review step: what will be offered, to whom first, and how long each carrier has to answer. */
export function BookingConfirmCard({ form, preview, pickup, drop, busy, onConfirm, onEdit }: Props) {
  return (
    <Card className="p-6">
      <h2 className="text-lg font-semibold">Check and confirm</h2>
      <p className="mb-4 mt-1 text-sm text-ink-muted">
        Confirming offers the load to the carrier with the lowest contract rate.
      </p>
      <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2.5 text-[15px]">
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
        {form.deliveryOrderNo && (
          <>
            <dt className="text-ink-muted">Delivery order</dt>
            <dd className="font-semibold">{form.deliveryOrderNo}</dd>
          </>
        )}
        <dt className="text-ink-muted">Load</dt>
        <dd className="font-semibold">
          {form.material} · {form.weightTonnes} t · {form.truckType}
        </dd>
        <dt className="text-ink-muted">Offered first to</dt>
        <dd>
          <span className="font-semibold">{preview.offeredFirst.name}</span> at{' '}
          <span className="font-semibold">{rupees(preview.offeredFirst.rate)}</span> (contract rate)
        </dd>
        <dt className="text-ink-muted">If it passes</dt>
        <dd>
          {preview.carriers.length > 1 ? (
            preview.carriers
              .slice(1)
              .map((c) => `${c.name} (${rupees(c.rate)})`)
              .join(', then ')
          ) : (
            <span className="text-ink-muted">No other carrier on contract for this lane.</span>
          )}
        </dd>
        <dt className="text-ink-muted">Answer within</dt>
        <dd>
          {preview.respondHours} hour{preview.respondHours > 1 ? 's' : ''} per carrier (first one by{' '}
          {timeIST(preview.respondBy)}). Set in Policies.
        </dd>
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
          Confirm and offer the load
        </Button>
        <Button variant="secondary" onClick={onEdit} disabled={busy}>
          Edit
        </Button>
      </div>
    </Card>
  );
}
