import { Banner } from '@/components/ui/Banner';
import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { rupees } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { tripRequest } from '@/utils/trip.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { TripPanelProps } from '@/types/trip.types';
import { RefusedPanel } from '@/components/trips/panels/RefusedPanel';

export function OnHoldPanel({ trip, onChanged }: TripPanelProps) {
  const { user } = useAuth();
  const toast = useToast();
  const ex = trip.exception;
  const p = ex?.proposal ?? null;
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const limit = user?.approvalLimit ?? null;
  const blocked =
    p &&
    (limit == null
      ? "Your role can't approve extra costs."
      : p.extraCost > limit
        ? `${rupees(p.extraCost)} is above your approval limit of ${rupees(limit)}.`
        : '');

  const decide = async (approve: boolean) => {
    setBusy(approve ? 'approve' : 'reject');
    const r = await tripRequest(
      `/trips/${trip.id}/exception/${approve ? 'approve' : 'reject'}`,
      approve ? {} : { reason },
    );
    setBusy(null);
    if (!r.ok) {
      if (r.fields.reason) setError(r.fields.reason);
      else toast({ tone: 'error', title: r.message });
      return;
    }
    toast({
      tone: 'success',
      title: approve ? 'Fix approved.' : 'Fix rejected.',
      text: approve ? 'The carrier goes ahead; you get the new ETA.' : 'The carrier is asked for another option.',
    });
    window.dispatchEvent(new Event('dtms:approvals-changed'));
    onChanged();
  };

  if (ex?.kind === 'REFUSED') return <RefusedPanel trip={trip} onChanged={onChanged} />;

  return (
    <Card className="border-tone-danger-line p-4">
      <div className="flex flex-wrap justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {ex ? `${ex.kind[0]}${ex.kind.slice(1).toLowerCase()} reported` : 'On hold'}
        </h2>
        <Chip tone="danger">On hold</Chip>
      </div>
      {ex && (
        <p className="mt-1.5 text-sm text-ink-muted">
          {ex.description} · reported {dateTimeIST(ex.at)}
        </p>
      )}
      {p ? (
        <div className="mt-4 rounded-card border-2 border-brand p-3.5">
          <div className="font-bold">Proposed fix: {p.label}</div>
          <div className="mt-1 text-sm text-ink-muted">
            {p.newEta ? `New ETA ${dateTimeIST(p.newEta)} · ` : ''}
            {p.extraCost
              ? `extra ${rupees(p.extraCost)}, ${p.payer === 'SHIPPER' ? 'billed to you' : 'carrier pays'}`
              : 'no extra cost'}
          </div>
        </div>
      ) : (
        <p className="mt-3 text-sm text-ink-muted">The exception agent is working out options with the carrier.</p>
      )}

      {ex?.status === 'AWAITING_SHIPPER' && (
        <>
          {blocked && (
            <Banner tone="info" className="mt-3">
              {blocked} It is in Approvals for someone who can.
            </Banner>
          )}
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Button disabled={!!blocked} loading={busy === 'approve'} onClick={() => decide(true)}>
              Approve fix · {rupees(p?.extraCost)}
            </Button>
            {!rejecting && (
              <Button variant="secondary" onClick={() => setRejecting(true)} disabled={limit == null}>
                Reject fix
              </Button>
            )}
          </div>
          {rejecting && (
            <div className="mt-3 flex flex-col gap-3 rounded-card bg-brand-soft p-4">
              <TextField
                label="Why"
                required
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setError('');
                }}
                error={error}
                placeholder="e.g. Carrier should bear this cost"
              />
              <div className="flex gap-2">
                <Button size="sm" variant="danger" loading={busy === 'reject'} onClick={() => decide(false)}>
                  Reject fix
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      {ex?.status === 'REJECTED' && (
        <p className="mt-3 text-sm">
          You rejected this fix: “{ex.decisionReason}”. Waiting for another option from the carrier.
        </p>
      )}
      {ex?.status === 'APPROVED' && (
        <p className="mt-3 text-sm">
          You approved this fix. The carrier is carrying it out; the shipment moves back on the road when done.
        </p>
      )}
      {ex?.status === 'OPEN' && p && (
        <p className="mt-3 text-sm">The carrier is handling this at their cost. Nothing is needed from you.</p>
      )}
    </Card>
  );
}
