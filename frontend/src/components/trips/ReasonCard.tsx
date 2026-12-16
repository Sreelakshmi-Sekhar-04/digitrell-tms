'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ago } from '@/utils/date.utils';
import { REASON_STATUSES } from '@/constants/trip-reason.constants';
import type { ReasonView, TripDetail } from '@/types/trip.types';
import { ReasonForm } from './ReasonForm';

const Line = ({ who, r }: { who: string; r: ReasonView | null | undefined }) => (
  <p className="text-[13.5px]">
    <span className="font-semibold">{who}:</span>{' '}
    {r ? (
      <>
        {r.text}
        {r.eta && <span className="text-ink-muted"> · new ETA {new Date(r.eta).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })}</span>}
        <span className="text-ink-muted"> · {ago(r.createdAt)} ago</span>
      </>
    ) : (
      <span className="text-ink-muted">none yet</span>
    )}
  </p>
);

/** Why the shipment is late or changed: the carrier's reason, the shipper's own, and a form to add one. */
export function ReasonCard({ trip, onChanged }: { trip: TripDetail; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const r = trip.reasons;
  if (!REASON_STATUSES.includes(trip.status) && !r?.carrier && !r?.shipper) return null;
  const canAdd = REASON_STATUSES.includes(trip.status);
  return (
    <Card className="flex flex-col gap-2 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Reasons</h2>
        {canAdd && !adding && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            Add a reason
          </Button>
        )}
      </div>
      <Line who={trip.carrier ? `Carrier (${trip.carrier})` : 'Carrier'} r={r?.carrier} />
      <Line who="You" r={r?.shipper} />
      {adding && (
        <ReasonForm
          tripId={trip.id}
          number={trip.number}
          onCancel={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            onChanged();
          }}
        />
      )}
    </Card>
  );
}
