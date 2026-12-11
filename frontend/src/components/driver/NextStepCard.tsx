'use client';

import { useState } from 'react';
import type { DriverTrip } from '@/types/driver.types';
import { DRIVER_STEP_UI } from '@/constants/driver.constants';
import { istLocalToIso, nowIstLocal, dateTimeIST } from '@/utils/date.utils';
import { photoProblem } from '@/utils/driver.utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useDriverAction } from './useDriverStep';

const big = 'min-h-[52px] w-full text-base';

/** The one thing to do now, driven by the API's `nextStep`. Inline forms ask only what the step needs. */
export function NextStepCard({
  trip,
  onTrip,
  onLocation,
}: {
  trip: DriverTrip;
  onTrip: (t: DriverTrip) => void;
  onLocation: () => void;
}) {
  const a = useDriverAction(trip.id, onTrip);
  const [eta, setEta] = useState('');
  const [good, setGood] = useState('');
  const [damaged, setDamaged] = useState('');
  const [remarks, setRemarks] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const s = trip.nextStep;
  const ui = DRIVER_STEP_UI[s] ?? { title: s };
  const fileErr = photoProblem(file);

  const simple = (done: string) => (
    <Button className={big} loading={a.busy} onClick={() => a.step({ step: s }, done)}>
      {ui.button}
    </Button>
  );

  let body = null;
  if (['ACKNOWLEDGE', 'ARRIVED_PICKUP', 'LOADING_STARTED', 'LOADING_COMPLETED'].includes(s)) body = simple('Saved.');
  else if (s === 'ARRIVED_DROP')
    body = (
      <>
        {simple('Arrival recorded.')}
        <Button variant="secondary" className={big} onClick={onLocation}>
          Update location
        </Button>
      </>
    );
  else if (s === 'DEPARTED')
    body = (
      <>
        {!trip.eta && (
          <TextField
            label="Expected arrival at delivery"
            required
            type="datetime-local"
            min={nowIstLocal()}
            value={eta}
            onChange={(e) => setEta(e.target.value)}
            error={a.fields.eta}
          />
        )}
        {trip.eta && <p className="text-sm text-ink-soft">Expected arrival: {dateTimeIST(trip.eta)}</p>}
        <Button
          className={big}
          loading={a.busy}
          disabled={!trip.eta && !eta}
          onClick={() => a.step({ step: s, ...(eta ? { eta: istLocalToIso(eta) } : {}) }, 'Trip started.')}
        >
          {ui.button}
        </Button>
      </>
    );
  else if (s === 'DELIVERED')
    body = (
      <>
        <TextField
          label="Good quantity received"
          required
          inputMode="numeric"
          value={good}
          onChange={(e) => setGood(e.target.value.replace(/\D/g, ''))}
          error={a.fields.goodQty}
        />
        <TextField
          label="Damaged quantity"
          optional
          inputMode="numeric"
          value={damaged}
          onChange={(e) => setDamaged(e.target.value.replace(/\D/g, ''))}
          error={a.fields.damagedQty}
        />
        <TextField
          label="Remarks"
          optional
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          maxLength={200}
          error={a.fields.remarks}
        />
        <Button
          className={big}
          loading={a.busy}
          disabled={good === ''}
          onClick={() =>
            a.step(
              {
                step: s,
                goodQty: Number(good),
                ...(damaged ? { damagedQty: Number(damaged) } : {}),
                ...(remarks.trim() ? { remarks: remarks.trim() } : {}),
              },
              'Delivery recorded.',
            )
          }
        >
          {ui.button}
        </Button>
      </>
    );
  else if (s === 'POD')
    body = (
      <>
        <div>
          <label htmlFor="pod-photo" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
            Photo of signed delivery copy
          </label>
          <input
            id="pod-photo"
            type="file"
            accept="image/*,application/pdf"
            capture="environment"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full min-h-[44px] rounded-btn border border-line-strong bg-white p-2 text-sm"
          />
          {(fileErr || a.fields.photo) && (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
              {fileErr || a.fields.photo}
            </p>
          )}
        </div>
        <TextField
          label="Remarks"
          optional
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          maxLength={200}
        />
        <Button
          className={big}
          loading={a.busy}
          disabled={!file || !!fileErr}
          onClick={() => {
            const f = new FormData();
            f.append('photo', file!);
            if (remarks.trim()) f.append('remarks', remarks.trim());
            a.form('/pod', f, 'Proof of delivery uploaded.');
          }}
        >
          Upload proof of delivery
        </Button>
      </>
    );

  return (
    <Card data-testid="next-step" className="flex flex-col gap-3 border-brand p-4" aria-labelledby="next-h">
      <h2 id="next-h" className="text-[18px] font-bold">
        {ui.title}
      </h2>
      {ui.note && <p className="text-sm text-ink-soft">{ui.note}</p>}
      {a.error && (
        <p role="alert" className="rounded-lg bg-tone-danger-bg px-3 py-2 text-sm font-semibold text-tone-danger">
          {a.error}
        </p>
      )}
      {body}
    </Card>
  );
}
