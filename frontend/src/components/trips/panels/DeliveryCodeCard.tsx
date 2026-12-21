import { useState } from 'react';
import { useTripAction } from '@/hooks/useTripAction';
import { timeIST } from '@/utils/date.utils';
import { CONFIRMED_BY_LABEL } from '@/constants/delivery.constants';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import type { TripPanelProps } from '@/types/trip.types';

/**
 * Truck at the receiver: a delivery code and a one-time confirmation link went by SMS to the consignee (or the
 * consignor, on a return). The code is never shown here. If no SMS could be sent or the consignee cannot be reached,
 * confirm receipt without the code (with a note). In development without an SMS gateway the SMS text is shown.
 */
export function DeliveryCodeCard({ trip, onChanged }: TripPanelProps) {
  const { busy, run } = useTripAction(onChanged);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const d = trip.deliveryCode;
  if (!d) return null;
  const who = d.recipient === 'CONSIGNOR' ? 'consignor' : 'consignee';
  if (d.confirmedAt)
    return (
      <Card className="p-5">
        <h2 className="text-base font-semibold">Receipt confirmed at the {who}</h2>
        <p className="mt-1 text-sm text-ink-muted">
          {d.confirmedBy === 'SHIPPER'
            ? `Confirmed by your team without the code: ${d.note}`
            : (CONFIRMED_BY_LABEL[d.confirmedBy ?? ''] ?? 'Confirmed')}
          .
        </p>
      </Card>
    );
  const expired = !!d.expiresAt && new Date(d.expiresAt).getTime() < Date.now();
  const resend = () =>
    run(
      'resend',
      `/trips/${trip.id}/delivery-code/resend`,
      {},
      { title: 'New delivery code sent.', text: 'The old code and link no longer work.' },
    );
  const confirm = async () =>
    setErrors(
      await run(
        'confirm',
        `/trips/${trip.id}/delivery-code/confirm`,
        { note },
        { title: 'Receipt confirmed.', text: 'The carrier can now mark it delivered.' },
      ),
    );
  return (
    <Card className="border-[#E9C9A0] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Truck at the {who} · delivery code</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {d.sentAt ? `A code and a confirmation link were sent at ${timeIST(d.sentAt)}` : 'No code has been sent'}
            {d.to ? ` to ${d.to}` : ''}. The {who} gives the code to the driver after counting the goods, or confirms
            through the link. The code is valid for 10 minutes.
          </p>
        </div>
        {d.locked ? (
          <Chip tone="danger">Too many wrong codes</Chip>
        ) : expired ? (
          <Chip tone="neutral">Code expired</Chip>
        ) : (
          <Chip tone="action">Waiting for the {who}</Chip>
        )}
      </div>
      {d.devSms && (
        <div className="mt-3 rounded-xl border border-dashed border-line-strong bg-[#F7F8FA] p-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Development only: no SMS gateway, this is the SMS the {who} would get
          </p>
          <p className="mt-1 break-all" data-testid="dev-sms">
            {d.devSms}
          </p>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2.5">
        <Button variant="secondary" loading={busy === 'resend'} onClick={resend}>
          Send a new code
        </Button>
        {!confirming && (
          <Button variant="ghost" onClick={() => setConfirming(true)}>
            Confirm receipt without the code
          </Button>
        )}
      </div>
      {confirming && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-line-faint p-4">
          <TextField
            label="How do you know the goods arrived?"
            required
            maxLength={200}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setErrors({});
            }}
            error={errors.note}
            placeholder="e.g. Consignee called; phone has no signal at the warehouse"
          />
          <div className="flex gap-2.5">
            <Button loading={busy === 'confirm'} onClick={confirm}>
              Confirm receipt
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
