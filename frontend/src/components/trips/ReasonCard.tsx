'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ago } from '@/utils/date.utils';
import { REASON_STATUSES } from '@/constants/trip-reason.constants';
import type { ReasonView, TripDetail } from '@/types/trip.types';
import { ReasonForm } from './ReasonForm';

const Line = ({ who, r }: { who: string; r: ReasonView | null | undefined }) => (
  <p className="text-sm">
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
  const empty = !r?.carrier && !r?.shipper;
  return (
    <Card className={`flex flex-col gap-2 ${empty && !adding ? 'px-4 py-2' : 'p-4'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2 className="text-lg font-semibold">Reasons</h2>
          {empty && <span className="text-sm text-ink-muted">None yet from {trip.carrier ?? 'the carrier'} or you</span>}
        </div>
        {canAdd && !adding && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            Add a reason
          </Button>
        )}
      </div>
      {!empty && (
        <>
          <Line who={trip.carrier ? `Carrier (${trip.carrier})` : 'Carrier'} r={r?.carrier} />
          <Line who="You" r={r?.shipper} />
        </>
      )}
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
