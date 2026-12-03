import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { EditBookingDrawer } from '@/components/trips/panels/EditBookingDrawer';
import { CancelDialog } from '@/components/trips/panels/CancelDialog';
import type { TripPanelProps } from '@/types/trip.types';

/** Header actions: edit and cancel the booking. */
export function TripActions({ trip, onChanged }: TripPanelProps) {
  const [editing, setEditing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  if (!trip.edit.extras && !trip.cancel.allowed && !trip.cancel.roleOnly) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {trip.edit.extras && (
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          Edit booking
        </Button>
      )}
      {(trip.cancel.allowed || trip.cancel.roleOnly) && (
        <Button
          size="sm"
          variant="danger"
          disabled={!trip.cancel.allowed}
          title={trip.cancel.reason ?? undefined}
          onClick={() => setCancelling(true)}
        >
          Cancel booking
        </Button>
      )}
      {editing && <EditBookingDrawer trip={trip} open onClose={() => setEditing(false)} onChanged={onChanged} />}
      {cancelling && <CancelDialog trip={trip} open onClose={() => setCancelling(false)} onChanged={onChanged} />}
    </div>
  );
}
