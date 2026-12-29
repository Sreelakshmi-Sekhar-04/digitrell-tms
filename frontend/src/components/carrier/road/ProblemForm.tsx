'use client';

import { Banner } from '@/components/ui/Banner';
import { useState } from 'react';
import { useCall } from '@/hooks/useCall';
import { PROBLEM_KIND_OPTIONS } from '@/constants/carrier.constants';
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
  const [kind, setKind] = useState('BREAKDOWN');
  const [description, setDescription] = useState('');
  const [eta, setEta] = useState('');
  const submit = () =>
    c.run(
      `/carrier/loads/${load.id}/exceptions`,
      {
        kind,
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
    <div className="mt-4 rounded-card border border-line-faint p-4">
      <h3 className="mb-2 text-base font-semibold">Report a problem</h3>
      {c.error && (
        <Banner tone="danger" className="mb-3">
{c.error}
</Banner>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SelectField label="What happened" value={kind} error={c.fields.kind} onChange={(e) => setKind(e.target.value)}>
          {PROBLEM_KIND_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Details (shipper and driver see this; no amounts)"
          required
          value={description}
          error={c.fields.description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Clutch failure near Krishnagiri"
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
