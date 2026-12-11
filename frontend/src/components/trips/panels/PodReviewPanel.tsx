import { useState } from 'react';
import { useTripAction } from '@/hooks/useTripAction';
import { rupees } from '@/utils/format.utils';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { useApi } from '@/hooks/useApi';
import { PodHistory, PodPages } from '@/components/trips/panels/PodPages';
import { Dialog } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { ChoiceChips, fromRupeeInput, toRupeeInput } from '@/components/ui/Choice';
import type { TripPanelProps, TripPod } from '@/types/trip.types';

/** Delivered: wait for the POD photo, or review a POD that shows a problem and raise a claim. */
export function PodReviewPanel({ trip, onChanged }: TripPanelProps) {
  const d = trip.delivery;
  const { user } = useAuth();
  const pods = useApi<{ pods: TripPod[] }>(`/trips/${trip.id}/pods`);
  const { busy, run } = useTripAction(() => {
    pods.reload();
    onChanged();
  });
  const open = trip.claims.filter((c) => c.status === 'RAISED');
  const [latest, ...earlier] = pods.data?.pods ?? [];
  const pod = latest?.status === 'PENDING_VERIFICATION' ? latest : null;
  const canVerify = can(user, 'pod.verify');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [form, setForm] = useState({
    kind: 'DAMAGE',
    qty: String(d?.damagedQty || ''),
    unitValue: '',
    description: d?.remarks ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const amount = (Number(form.qty) || 0) * (fromRupeeInput(form.unitValue) ?? 0);

  if (!pod) {
    const rejected = latest?.status === 'REJECTED' ? latest : null;
    return (
      <Card className="p-5">
        <h2 className="text-lg font-semibold">
          {rejected ? 'Delivered · POD rejected, waiting for a new one' : 'Delivered · waiting for the POD'}
        </h2>
        <p className="mt-1.5 text-sm text-ink-muted">
          Receiver confirmed {d?.goodQty} received in good order{d?.damagedQty ? `, ${d.damagedQty} damaged` : ''}.{' '}
          {rejected
            ? `You rejected the last POD${rejected.rejectReason ? `: ${rejected.rejectReason}` : ''}. The carrier and driver have been asked to upload it again.`
            : 'The carrier or driver has been asked for the signed LR pages.'}
        </p>
        <PodHistory pods={rejected ? [rejected, ...earlier] : earlier} />
      </Card>
    );
  }

  const raise = async () => {
    setErrors(
      await run(
        'claim',
        `/trips/${trip.id}/claims`,
        { ...form, unitValue: fromRupeeInput(form.unitValue) },
        { title: 'Claim raised.', text: 'The carrier is asked to accept or dispute it.' },
      ),
    );
  };

  return (
    <Card className="border-[#E9C9A0] p-5">
      <div className="flex flex-wrap justify-between gap-3">
        <h2 className="text-lg font-semibold">Delivered · POD waiting for verification</h2>
        <Chip tone="action">{canVerify ? 'Your decision' : 'Waiting for an approver'}</Chip>
      </div>
      <p className="mt-1.5 text-sm text-ink-muted">
        Receiver confirmed {d?.goodQty} good{d?.damagedQty ? `, ${d.damagedQty} damaged` : ''}. Uploaded{' '}
        {dateTimeIST(pod.uploadedAt)}
        {pod.uploadedBy ? ` by ${pod.uploadedBy}` : ''}. Check the pages against the LR, then approve or reject.
        {pod.remarks ? ` Carrier note: “${pod.remarks}”.` : ''} The consignee’s receipt does not approve the POD.
      </p>
      <div className="mt-4 flex flex-wrap items-start gap-4">
        <div className="flex min-w-[200px] max-w-[260px] flex-col gap-2">
          <PodPages pod={pod} />
        </div>
        <div className="flex min-w-[260px] flex-1 flex-col gap-3">
          {open.map((c) => (
            <p key={c.id} className="rounded-xl bg-tone-progress-bg px-3.5 py-2.5 text-sm text-[#0B3F60]">
              Claim {c.number} raised for {rupees(c.amount)}. It stays open while you accept the POD.
            </p>
          ))}
          {open.length === 0 && (
            <div className="flex flex-col gap-3 rounded-xl bg-brand-soft p-4">
              <ChoiceChips
                label="Claim for"
                options={[
                  { value: 'DAMAGE', label: 'Damage' },
                  { value: 'SHORTAGE', label: 'Shortage' },
                ]}
                value={form.kind}
                onChange={(v) => setForm({ ...form, kind: v })}
              />
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  label="Units"
                  required
                  inputMode="numeric"
                  value={form.qty}
                  onChange={(e) => {
                    setForm({ ...form, qty: e.target.value.replace(/\D/g, '') });
                    setErrors({ ...errors, qty: '' });
                  }}
                  error={errors.qty}
                />
                <TextField
                  label="Value of one unit (₹)"
                  required
                  inputMode="numeric"
                  value={form.unitValue}
                  onChange={(e) => {
                    setForm({ ...form, unitValue: toRupeeInput(e.target.value) });
                    setErrors({ ...errors, unitValue: '' });
                  }}
                  error={errors.unitValue}
                  help="From your invoice to the buyer."
                />
              </div>
              <TextField
                label="What is wrong"
                required
                value={form.description}
                onChange={(e) => {
                  setForm({ ...form, description: e.target.value });
                  setErrors({ ...errors, description: '' });
                }}
                error={errors.description}
              />
              <Button className="self-start" onClick={raise} loading={busy === 'claim'}>
                Raise claim {amount > 0 ? rupees(amount) : ''}
              </Button>
            </div>
          )}
          {canVerify ? (
            <div className="flex flex-wrap gap-2">
              <Button
                loading={busy === 'accept'}
                onClick={() =>
                  run(
                    'accept',
                    `/trips/${trip.id}/pod/accept`,
                    {},
                    { title: 'POD approved.', text: 'The carrier can now invoice this shipment.' },
                  )
                }
              >
                {open.length ? 'Approve POD' : 'Approve POD, no claim'}
              </Button>
              <Button variant="secondary" onClick={() => setRejecting(true)}>
                Reject POD
              </Button>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">Only a logistics head or an approver can approve or reject the POD.</p>
          )}
        </div>
      </div>
      <PodHistory pods={earlier} />
      <Dialog
        open={rejecting}
        title="Reject this POD"
        onClose={() => setRejecting(false)}
        actions={
          <>
            <Button variant="secondary" data-autofocus onClick={() => setRejecting(false)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              loading={busy === 'reject'}
              onClick={async () => {
                if (!reason.trim()) return setReasonError('Say what is wrong so the carrier can fix it.');
                const f = await run(
                  'reject',
                  `/trips/${trip.id}/pod/reject`,
                  { reason: reason.trim() },
                  { title: 'POD rejected.', text: 'The carrier and driver are asked to upload it again.' },
                );
                if (f.reason) return setReasonError(f.reason);
                setRejecting(false);
                setReason('');
              }}
            >
              Reject POD
            </Button>
          </>
        }
      >
        <TextField
          label="Why is it rejected?"
          required
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonError('');
          }}
          error={reasonError}
          placeholder="e.g. Signature missing on page 2"
        />
      </Dialog>
    </Card>
  );
}
