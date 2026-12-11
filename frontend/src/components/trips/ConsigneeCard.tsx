'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { prettyPhone } from '@/utils/format.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { formErrors, useApi } from '@/hooks/useApi';
import { CONSIGNEE_ACTION_LABELS, CONSIGNEE_LOCKED_STATUSES } from '@/constants/trip.constants';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { SelectField, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { FormError } from '@/hooks/useDrawerForm';
import type { Consignee } from '@/types/master.types';
import type { ConsigneeHistoryRow, TripPanelProps } from '@/types/trip.types';

/** Who receives the goods: set or change the consignee (with a reason) and see who it was before. */
export function ConsigneeCard({ trip, onChanged }: TripPanelProps) {
  const { user } = useAuth();
  const toast = useToast();
  const c = trip.consignee;
  const locked = CONSIGNEE_LOCKED_STATUSES.includes(trip.status);
  const canAssign = can(user, 'shipment.assign_consignee') && !locked;
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<ConsigneeHistoryRow[]>(trip.consigneeHistory ?? []);
  const options = useApi<{ consignees: Consignee[] }>(editing ? '/consignees' : null);

  useEffect(() => setHistory(trip.consigneeHistory ?? []), [trip.id, trip.consigneeHistory]);

  const put = async (consigneeId: string | null, why: string) =>
    api<{ ok: boolean; changed: boolean; history: ConsigneeHistoryRow[] }>(`/trips/${trip.id}/consignee`, {
      method: 'PUT',
      json: { consigneeId, reason: why },
    });

  const save = async () => {
    setBusy(true);
    setError('');
    setErrors({});
    try {
      const r = await put(choice || null, reason.trim());
      setHistory(r.history);
      toast({ tone: 'success', title: r.changed ? 'Consignee updated.' : 'Nothing changed.' });
      setEditing(false);
      setReason('');
      if (r.changed) onChanged();
    } catch (err) {
      const f = formErrors(err);
      setErrors(f.fields);
      setError(f.message);
    } finally {
      setBusy(false);
    }
  };

  const active = (options.data?.consignees ?? []).filter((x) => x.isActive);
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Consignee</h2>
        {canAssign && !editing && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setChoice(c?.id ?? '');
              setEditing(true);
            }}
          >
            {c ? 'Change consignee' : 'Set consignee'}
          </Button>
        )}
      </div>
      {c ? (
        <dl className="grid grid-cols-[90px_1fr] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-ink-muted">Name</dt>
          <dd className="font-semibold">
            {c.name} <span className="font-normal text-ink-muted">({c.number})</span>
          </dd>
          {c.contactName && (
            <>
              <dt className="text-ink-muted">Contact</dt>
              <dd>{c.contactName}</dd>
            </>
          )}
          {(c.phone || c.email) && (
            <>
              <dt className="text-ink-muted">Reach</dt>
              <dd>{[c.phone ? prettyPhone(c.phone) : '', c.email ?? ''].filter(Boolean).join(' · ')}</dd>
            </>
          )}
          {c.city && (
            <>
              <dt className="text-ink-muted">City</dt>
              <dd>{c.city}</dd>
            </>
          )}
        </dl>
      ) : (
        <p className="text-sm text-ink-muted">No consignee set. The receiver contact on the shipment still gets the ETA.</p>
      )}
      {editing && (
        <div className="mt-3 flex flex-col gap-3 rounded-xl bg-brand-soft p-3.5">
          <FormError message={error} />
          <SelectField label="Consignee" value={choice} onChange={(e) => setChoice(e.target.value)} error={errors.consigneeId}>
            <option value="">{c ? 'None (remove consignee)' : 'Choose consignee'}</option>
            {active.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.number})
              </option>
            ))}
          </SelectField>
          {c && (
            <TextField
              label="Reason for the change"
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setErrors((x) => ({ ...x, reason: '' }));
              }}
              error={errors.reason}
              placeholder="e.g. Goods now go to the Pune warehouse"
            />
          )}
          <div className="flex gap-2">
            <Button size="sm" loading={busy} onClick={save}>
              Save consignee
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {history.length > 0 && (
        <ul aria-label="Consignee history" className="mt-3 flex flex-col gap-1.5 border-t border-line-faint pt-3 text-[13px]">
          {history.map((h, i) => (
            <li key={i}>
              <strong>{CONSIGNEE_ACTION_LABELS[h.action] ?? h.action}</strong>
              {h.from ? ` from ${h.from}` : ''}
              {h.to ? ` to ${h.to}` : ''} · {h.by} · {dateTimeIST(h.at)}
              {h.reason ? <span className="text-ink-muted"> — {h.reason}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
