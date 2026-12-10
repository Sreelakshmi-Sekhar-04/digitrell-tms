'use client';

import { useState, type FormEvent } from 'react';
import { useCall } from '@/hooks/useCall';
import { localToIso } from '@/utils/date.utils';
import { FIELD_REPORT_KINDS } from '@/constants/consignee.constants';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';

/** Report a problem from the road: type, what happened, when, where (optional) and a photo or document (optional). */
export function ReportProblemForm({ tripId, onDone }: { tripId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [at, setAt] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const call = useCall(() => {
    setOpen(false);
    setKind('');
    setDescription('');
    setLocation('');
    setAt('');
    setFile(null);
    onDone();
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('kind', kind);
    fd.append('description', description);
    if (location) fd.append('location', location);
    const iso = localToIso(at);
    if (iso) fd.append('occurredAt', iso);
    if (file) fd.append('photo', file);
    call.run(`/driver/trips/${tripId}/reports`, fd, 'Problem reported. Your dispatcher has been told.');
  };

  if (!open)
    return (
      <Button variant="danger" className="w-full" onClick={() => setOpen(true)}>
        Report a problem
      </Button>
    );
  return (
    <Card className="p-4">
      <form className="flex flex-col gap-3" onSubmit={submit} aria-label="Report a problem">
        <h2 className="text-base font-semibold">Report a problem</h2>
        <SelectField label="What happened" required value={kind} onChange={(e) => setKind(e.target.value)} error={call.fields.kind}>
          <option value="">Choose…</option>
          {FIELD_REPORT_KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </SelectField>
        <TextField label="Describe it" required value={description} onChange={(e) => setDescription(e.target.value)} error={call.fields.description} />
        <TextField label="When" optional type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} error={call.fields.occurredAt} help="Leave empty for now." />
        <TextField label="Where" optional value={location} onChange={(e) => setLocation(e.target.value)} error={call.fields.location} />
        <div>
          <label htmlFor="report-photo" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
            Photo or document <span className="font-normal text-ink-muted">(optional)</span>
          </label>
          <input id="report-photo" type="file" accept="image/*,application/pdf" capture="environment" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm" />
        </div>
        {call.error && (
          <p role="alert" className="text-sm font-semibold text-tone-danger">
            {call.error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" loading={call.busy}>
            Send report
          </Button>
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
