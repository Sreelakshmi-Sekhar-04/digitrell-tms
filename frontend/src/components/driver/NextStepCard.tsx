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
  const [files, setFiles] = useState<File[]>([]);
  // Optional note and photo for a milestone step.
  const [note, setNote] = useState('');
  const [stepPhoto, setStepPhoto] = useState<File | null>(null);
  const s = trip.nextStep;
  const ui = DRIVER_STEP_UI[s] ?? { title: s };
  const fileErr = files.map((f) => photoProblem(f)).find(Boolean) ?? '';
  const stepPhotoErr = photoProblem(stepPhoto);
  const milestone = ['ACKNOWLEDGE', 'ARRIVED_PICKUP', 'LOADING_STARTED', 'LOADING_COMPLETED', 'DEPARTED', 'ARRIVED_DROP', 'DELIVERED'].includes(s);

  /** One step: JSON, or multipart when there is a photo. The note is sent as `remarks`. */
  const send = (body: Record<string, unknown>, done: string) => {
    const withNote = { ...body, ...(note.trim() && !body.remarks ? { remarks: note.trim() } : {}) };
    if (!stepPhoto) return a.step(withNote, done);
    const f = new FormData();
    for (const [k, v] of Object.entries(withNote)) if (v != null) f.append(k, String(v));
    f.append('photo', stepPhoto);
    return a.form('/steps', f, done);
  };
  const simple = (done: string) => (
    <Button className={big} loading={a.busy} disabled={!!stepPhotoErr} onClick={() => send({ step: s }, done)}>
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
          disabled={(!trip.eta && !eta) || !!stepPhotoErr}
          onClick={() => send({ step: s, ...(eta ? { eta: istLocalToIso(eta) } : {}) }, 'Trip started.')}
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
          disabled={good === '' || !!stepPhotoErr}
          onClick={() =>
            send(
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
        {trip.pod.status === 'REJECTED' && (
          <p role="status" className="rounded-lg bg-tone-danger-bg px-3 py-2 text-sm text-tone-danger">
            <strong>Your last proof of delivery was rejected.</strong>
            {trip.pod.rejectReason ? ` Reason: ${trip.pod.rejectReason}` : ''} Upload a clearer copy.
          </p>
        )}
        <div>
          <label htmlFor="pod-photo" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
            Photos of the signed delivery copy (one per page)
          </label>
          <input
            id="pod-photo"
            type="file"
            multiple
            accept="image/*,application/pdf"
            onChange={(e) => setFiles(Array.from(e.target.files ?? []))}
            className="block w-full min-h-[44px] rounded-btn border border-line-strong bg-white p-2 text-sm"
          />
          {files.length > 0 && <p className="mt-1 text-xs text-ink-muted">{files.length} page(s) chosen.</p>}
          {(fileErr || a.fields.files) && (
            <p role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
              {fileErr || a.fields.files}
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
          disabled={!files.length || !!fileErr}
          onClick={() => {
            const f = new FormData();
            files.forEach((x) => f.append('files', x));
            if (remarks.trim()) f.append('remarks', remarks.trim());
            a.form('/pod', f, 'Proof of delivery uploaded. It now waits for verification.');
          }}
        >
          {trip.pod.status === 'REJECTED' ? 'Upload proof of delivery again' : 'Upload proof of delivery'}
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
      {milestone && (
        <details className="rounded-lg border border-line p-2.5">
          <summary className="min-h-[36px] cursor-pointer text-sm font-semibold text-ink-soft">
            Add a note or photo (optional)
          </summary>
          <div className="mt-2 flex flex-col gap-2.5">
            <TextField
              label="Note"
              optional
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              error={a.fields.remarks}
            />
            <div>
              <label htmlFor="step-photo" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
                Photo
              </label>
              <input
                id="step-photo"
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => setStepPhoto(e.target.files?.[0] ?? null)}
                className="block w-full min-h-[44px] rounded-btn border border-line-strong bg-white p-2 text-sm"
              />
              {(stepPhotoErr || a.fields.photo) && (
                <p role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
                  {stepPhotoErr || a.fields.photo}
                </p>
              )}
            </div>
          </div>
        </details>
      )}
      {body}
    </Card>
  );
}
