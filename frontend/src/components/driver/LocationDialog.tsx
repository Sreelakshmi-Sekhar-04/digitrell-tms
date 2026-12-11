'use client';

import { useState } from 'react';
import type { DriverTrip } from '@/types/driver.types';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { useDriverAction } from './useDriverStep';

/** Fills a text box with the phone's position, only when the driver taps the button. */
export function UseMyLocation({ onFound }: { onFound: (v: string) => void }) {
  const [msg, setMsg] = useState('');
  if (typeof navigator !== 'undefined' && !navigator.geolocation) return null;
  return (
    <div>
      <Button
        variant="secondary"
        size="sm"
        onClick={() =>
          navigator.geolocation.getCurrentPosition(
            (p) => (setMsg(''), onFound(`${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`)),
            () => setMsg("Couldn't get your location. Type it instead."),
            { timeout: 10000 },
          )
        }
      >
        Use my location
      </Button>
      {msg && (
        <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger">
          {msg}
        </p>
      )}
    </div>
  );
}

export function LocationDialog({
  trip,
  open,
  onClose,
  onTrip,
}: {
  trip: DriverTrip;
  open: boolean;
  onClose: () => void;
  onTrip: (t: DriverTrip) => void;
}) {
  const [location, setLocation] = useState('');
  const a = useDriverAction(trip.id, onTrip);
  return (
    <Dialog
      open={open}
      title="Update location"
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={a.busy}
            disabled={!location.trim()}
            onClick={async () => {
              if (await a.step({ step: 'LOCATION', location: location.trim() }, 'Location sent.'))
                setLocation(''), onClose();
            }}
          >
            Send location
          </Button>
        </>
      }
    >
      {a.error && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {a.error}
        </p>
      )}
      <TextField
        label="Where are you now?"
        data-autofocus
        value={location}
        onChange={(e) => setLocation(e.target.value)}
        error={a.fields.location}
        placeholder="e.g. Near Krishnagiri toll"
      />
      <UseMyLocation onFound={setLocation} />
    </Dialog>
  );
}
