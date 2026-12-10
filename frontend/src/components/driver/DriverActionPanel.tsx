'use client';

import { useState, type FormEvent } from 'react';
import { useCall } from '@/hooks/useCall';
import { localToIso } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import type { DriverTripDetail } from '@/types/field.types';

const STEP_DONE: Record<string, string> = {
  ACKNOWLEDGE: 'Trip acknowledged.',
  REACHED_PICKUP: 'Arrival at pickup recorded.',
  LOADING_STARTED: 'Loading started.',
  LOADING_DONE: 'Loading completed.',
  DEPARTED: 'Trip started. Drive safe.',
  REACHED_DROP: 'Arrival at delivery recorded.',
};

/** The one next step of the trip, as a big button (or a short form where the step needs input). */
export function DriverActionPanel({ trip, onDone }: { trip: DriverTripDetail; onDone: () => void }) {
  const call = useCall(onDone);
  const [eta, setEta] = useState('');
  const [good, setGood] = useState('');
  const [damaged, setDamaged] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [lr, setLr] = useState(trip.lrNumber ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [location, setLocation] = useState('');
  const base = `/driver/trips/${trip.id}`;
  const a = trip.nextAction;

  const step = (key: string, extra: Record<string, unknown> = {}) =>
    key === 'ACKNOWLEDGE'
      ? call.run(`${base}/acknowledge`, {}, STEP_DONE[key])
      : call.run(`${base}/steps`, { step: key, ...extra }, STEP_DONE[key]);

  const deliver = (e: FormEvent) => {
    e.preventDefault();
    call.run(`${base}/delivered`, { goodQty: Number(good), damagedQty: Number(damaged || 0), remarks: remarks || undefined }, 'Delivery recorded.');
  };
  const submitPod = (e: FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    if (photo) fd.append('photo', photo);
    if (lr) fd.append('lrNumber', lr);
    if (remarks) fd.append('remarks', remarks);
    call.run(`${base}/pod`, fd, 'POD submitted.');
  };
  const shareLocation = (e: FormEvent) => {
    e.preventDefault();
    call.run(`${base}/steps`, { step: 'LOCATION', location }, 'Location shared.').then((ok) => ok && setLocation(''));
  };

  const err = call.error && (
    <p role="alert" className="text-sm font-semibold text-tone-danger">
      {call.error}
    </p>
  );

  return (
    <Card className="flex flex-col gap-3 border-brand p-4" aria-label="Next step">
      <h2 className="text-base font-semibold">{a ? `Next: ${a.label}` : 'Nothing to do right now'}</h2>
      {!a && trip.status === 'TRUCK_CONFIRMED' && <p className="text-sm text-ink-muted">Waiting for the LR. Your dispatcher will tell you when to go.</p>}
      {!a && trip.status === 'ON_HOLD' && <p className="text-sm text-ink-muted">The trip is on hold. Wait for your dispatcher.</p>}
      {!a && trip.status === 'DELIVERED' && <p className="text-sm text-ink-muted">POD submitted. Thank you.</p>}

      {a && ['ACKNOWLEDGE', 'REACHED_PICKUP', 'LOADING_STARTED', 'LOADING_DONE', 'REACHED_DROP'].includes(a.key) && (
        <Button className="w-full" loading={call.busy} onClick={() => step(a.key)}>
          {a.key === 'ACKNOWLEDGE' ? 'Acknowledge trip' : a.label}
        </Button>
      )}

      {a?.key === 'DEPARTED' && (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); step('DEPARTED', { eta: localToIso(eta) }); }}>
          <TextField
            label="Expected arrival at delivery"
            type="datetime-local"
            value={eta}
            onChange={(e) => setEta(e.target.value)}
            error={call.fields.eta}
            help={trip.eta ? 'Leave empty to keep the ETA already given.' : undefined}
          />
          <Button type="submit" className="w-full" loading={call.busy}>
            Depart: start the trip
          </Button>
        </form>
      )}

      {a?.key === 'DELIVERED' && (
        <form className="flex flex-col gap-3" onSubmit={deliver}>
          <div className="grid grid-cols-2 gap-3">
            <TextField label="Units in good order" required inputMode="numeric" value={good} onChange={(e) => setGood(e.target.value)} error={call.fields.goodQty} />
            <TextField label="Damaged or short" inputMode="numeric" value={damaged} onChange={(e) => setDamaged(e.target.value)} error={call.fields.damagedQty} />
          </div>
          <TextField label="Remarks" optional value={remarks} onChange={(e) => setRemarks(e.target.value)} error={call.fields.remarks} />
          <Button type="submit" className="w-full" loading={call.busy}>
            Mark delivered
          </Button>
        </form>
      )}

      {a?.key === 'POD' && (
        <form className="flex flex-col gap-3" onSubmit={submitPod}>
          <div>
            <label htmlFor="pod-photo" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
              Photo of the signed POD <span aria-hidden="true" className="text-attention">*</span>
            </label>
            <input id="pod-photo" type="file" accept="image/*,application/pdf" capture="environment" required onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className="block w-full text-sm" />
            {call.fields.photo && <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger">{call.fields.photo}</p>}
          </div>
          <TextField label="LR number on the signed copy" value={lr} onChange={(e) => setLr(e.target.value)} error={call.fields.lrNumber} />
          <TextField label="Remarks" optional value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          <Button type="submit" className="w-full" loading={call.busy}>
            Submit POD
          </Button>
        </form>
      )}

      {trip.status === 'IN_TRANSIT' && (
        <form className="flex items-end gap-2 border-t border-line pt-3" onSubmit={shareLocation}>
          <div className="flex-1">
            <TextField label="Where are you now?" value={location} onChange={(e) => setLocation(e.target.value)} error={call.fields.location} placeholder="e.g. Solapur bypass" />
          </div>
          <Button type="submit" variant="secondary" loading={call.busy} disabled={!location}>
            Share
          </Button>
        </form>
      )}
      {err}
    </Card>
  );
}
