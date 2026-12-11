'use client';

import { useState } from 'react';
import { useCall } from '@/hooks/useCall';
import { ERR_BOX, PROBLEM_REASON_OPTIONS } from '@/constants/carrier.constants';
import { localToIso } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Button } from '@/components/ui/Button';
import { SelectField, TextField } from '@/components/ui/Field';

/** Report a breakdown, accident, delay or other problem. A delay with a new ETA is only a notice; the rest puts the load on hold. */
export function ProblemForm({
  load,
  onDone,
  onCancel,
}: {
  load: LoadDetail;
  onDone: () => void;
  onCancel: () => void;
}) {
  const c = useCall(onDone);
  const [reason, setReason] = useState('VEHICLE_BREAKDOWN');
  const [place, setPlace] = useState('');
  const kind = PROBLEM_REASON_OPTIONS.find((o) => o.value === reason)!.kind;
  const [description, setDescription] = useState('');
  const [eta, setEta] = useState('');
  const submit = () =>
    c.run(
      `/carrier/loads/${load.id}/exceptions`,
      {
        reason,
        location: place || undefined,
        description,
        proposal:
          kind === 'DELAY' && eta
            ? { fix: 'WAIT', label: 'Delayed; new ETA given', newEta: localToIso(eta), extraCost: 0, payer: 'CARRIER' }
            : undefined,
      },
      kind === 'DELAY' && eta
        ? 'Delay noted. The shipper sees the new ETA.'
        : 'Problem reported. The shipment is on hold: propose a fix.',
    );
  return (
    <div className="mt-4 rounded-xl border border-line-faint p-4">
      <h3 className="mb-2 text-base font-bold">Report a problem</h3>
      {c.error && (
        <p role="alert" className={ERR_BOX}>
          {c.error}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label="What happened" value={reason} error={c.fields.reason} onChange={(e) => setReason(e.target.value)}>
          {PROBLEM_REASON_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Details"
          required
          value={description}
          error={c.fields.description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Clutch failure near Krishnagiri"
        />
        <TextField
          label="Where"
          optional
          value={place}
          error={c.fields.location}
          onChange={(e) => setPlace(e.target.value)}
          placeholder="e.g. Krishnagiri toll"
        />
        {kind === 'DELAY' && (
          <TextField
            label="New ETA at drop"
            optional
            type="datetime-local"
            value={eta}
            error={c.fields['proposal.newEta']}
            onChange={(e) => setEta(e.target.value)}
          />
        )}
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        {kind === 'DELAY'
          ? 'A delay with a new ETA is just a notice to the shipper.'
          : 'The shipment goes on hold until the fix is agreed and carried out.'}
      </p>
      <div className="mt-3 flex gap-3">
        <Button loading={c.busy} onClick={submit}>
          Report problem
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Back
        </Button>
      </div>
    </div>
  );
}
