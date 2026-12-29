import { useState } from 'react';
import { useTripAction } from '@/hooks/useTripAction';
import { dateTimeIST } from '@/utils/date.utils';
import { REFUSAL_DECISIONS } from '@/constants/delivery.constants';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { DeliveryPhotos } from '@/components/trips/DeliveryPhotos';
import type { TripPanelProps } from '@/types/trip.types';

/**
 * The consignee refused the delivery. Nothing was delivered; the driver's reason and photos are kept. The shipper
 * decides: deliver again, return the goods to the consignor, or hold (cancelling stays under Cancel).
 */
export function RefusedPanel({ trip, onChanged }: TripPanelProps) {
  const { busy, run } = useTripAction(onChanged);
  const [decision, setDecision] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const ex = trip.exception!;
  const decide = async () =>
    setErrors(
      await run(
        'decide',
        `/trips/${trip.id}/refusal/decide`,
        { decision, note: note || undefined },
        { title: 'Decision sent to the carrier.' },
      ),
    );
  return (
    <Card className="border-tone-danger-line p-4">
      <div className="flex flex-wrap justify-between gap-3">
        <h2 className="text-lg font-semibold">Delivery refused by the consignee</h2>
        <Chip tone="danger">On hold</Chip>
      </div>
      <p className="mt-1.5 text-sm text-ink-muted">
        {ex.description} · recorded {dateTimeIST(ex.at)}
      </p>
      <DeliveryPhotos side="shipper" tripId={trip.id} photos={trip.deliveryPhotos} kinds={['REFUSAL']} />
      {ex.decisionReason && <p className="mt-3 text-sm">Your last decision: {ex.decisionReason}</p>}
      <fieldset className="mt-4">
        <legend className="mb-2 text-sm font-semibold">What happens next</legend>
        <div className="flex flex-col gap-2">
          {REFUSAL_DECISIONS.map((d) => (
            <label key={d.value} className="flex cursor-pointer items-start gap-2 text-sm">
              <input
                type="radio"
                name="refusal-decision"
                value={d.value}
                checked={decision === d.value}
                onChange={() => {
                  setDecision(d.value);
                  setErrors({});
                }}
                className="mt-1"
              />
              <span>
                <span className="font-semibold">{d.label}</span>
                <span className="block text-xs text-ink-muted">{d.help}</span>
              </span>
            </label>
          ))}
        </div>
        {errors.decision && (
          <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger-ink">
            {errors.decision}
          </p>
        )}
      </fieldset>
      <div className="mt-3 max-w-lg">
        <TextField
          label="Note for the carrier"
          optional
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          error={errors.note}
          placeholder="e.g. Consignee will accept tomorrow 10 am"
        />
      </div>
      <Button className="mt-3" loading={busy === 'decide'} disabled={!decision} onClick={decide}>
        Send decision
      </Button>
    </Card>
  );
}
