'use client';

import { useState } from 'react';
import type { DriverTrip } from '@/types/driver.types';
import { ISSUE_REASONS } from '@/constants/driver.constants';
import { istLocalToIso, nowIstLocal } from '@/utils/date.utils';
import { photoProblem } from '@/utils/driver.utils';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { useDriverAction } from './useDriverStep';
import { UseMyLocation } from './LocationDialog';

/** Report a problem: reason chips, what happened, optional place, new ETA and photo. */
export function ProblemDialog({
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
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [eta, setEta] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const a = useDriverAction(trip.id, onTrip);
  const fileErr = photoProblem(file);

  const send = async () => {
    const f = new FormData();
    f.append('reason', reason);
    f.append('description', description.trim());
    if (location.trim()) f.append('location', location.trim());
    if (eta) f.append('newEta', istLocalToIso(eta)!);
    if (file) f.append('photo', file);
    if (await a.form('/issues', f, 'Problem reported. Your office has been told.')) {
      setReason('');
      setDescription('');
      setLocation('');
      setEta('');
      setFile(null);
      onClose();
    }
  };

  return (
    <Dialog
      open={open}
      title="Report a problem"
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={a.busy} disabled={!reason || !description.trim() || !!fileErr} onClick={send}>
            Send report
          </Button>
        </>
      }
    >
      {a.error && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {a.error}
        </p>
      )}
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold text-ink-soft">What happened?</legend>
        <div className="flex flex-wrap gap-2">
          {ISSUE_REASONS.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={reason === r.value}
              data-autofocus={r.value === ISSUE_REASONS[0].value ? true : undefined}
              onClick={() => setReason(r.value)}
              className={`min-h-[44px] rounded-full border px-3.5 text-sm font-semibold ${reason === r.value ? 'border-brand bg-brand text-white' : 'border-line-strong bg-white text-ink'}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        {a.fields.reason && (
          <p role="alert" className="mt-1.5 text-xs font-semibold text-tone-danger">
            {a.fields.reason}
          </p>
        )}
      </fieldset>
      <TextField
        label="Describe the problem"
        required
        maxLength={200}
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        error={a.fields.description}
        help={`${description.length}/200`}
      />
      <TextField
        label="Where are you?"
        optional
        value={location}
        onChange={(e) => setLocation(e.target.value)}
        error={a.fields.location}
      />
      <UseMyLocation onFound={setLocation} />
      <TextField
        label="New expected arrival"
        optional
        type="datetime-local"
        min={nowIstLocal()}
        value={eta}
        onChange={(e) => setEta(e.target.value)}
        error={a.fields.newEta}
      />
      <div>
        <label htmlFor="issue-photo" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
          Photo <span className="font-normal text-ink-muted">(optional)</span>
        </label>
        <input
          id="issue-photo"
          type="file"
          accept="image/*"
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
    </Dialog>
  );
}
