'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formErrors } from '@/hooks/useApi';
import { prettyPhone } from '@/utils/format.utils';
import { dateShort, timeIST } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { ConsigneePicker } from '@/components/bookings/ConsigneePicker';
import { AuthFileLink } from '@/components/field/AuthFileLink';
import type { TripDetail } from '@/types/trip.types';
import type { Consignee, ConsigneeReceipt } from '@/types/consignee.types';

const LOCKED = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED', 'CANCELLED'];
const at = (iso: string) => `${dateShort(iso)}, ${timeIST(iso)}`;

/** Shipment detail: who receives it, the change flow (audited, with a reason) and the consignee's receipt. */
export function ConsigneeCard({ trip, onChanged }: { trip: TripDetail; onChanged: () => void }) {
  const { user } = useAuth();
  const toast = useToast();
  const c = trip.consignee ?? null;
  const receipt = trip.consigneeReceipt ?? null;
  const canChange =
    (user?.permissions ?? []).includes('shipment.assign_consignee') && !LOCKED.includes(trip.status) && !receipt?.confirmedAt;
  const [editing, setEditing] = useState(false);
  const [next, setNext] = useState<Consignee | null>(null);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await api(`/trips/${trip.id}/consignee`, { method: 'PUT', json: { consigneeId: next?.id ?? null, reason: reason.trim() || null } });
      toast({ tone: 'success', title: next ? `Consignee set to ${next.name}.` : 'Consignee removed.' });
      setEditing(false);
      setNext(null);
      setReason('');
      onChanged();
    } catch (err) {
      const { fields, message } = formErrors(err);
      setErrors(Object.keys(fields).length ? fields : { consigneeId: message });
    } finally {
      setBusy(false);
    }
  };

  if (!c && !canChange) return null;
  return (
    <Card className="p-5" data-testid="consignee-card">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Consignee</h2>
        {canChange && !editing && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            {c ? 'Change' : 'Add consignee'}
          </Button>
        )}
      </div>
      {c ? (
        <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-ink-muted">Name</dt>
          <dd>
            {c.name} <span className="text-ink-muted">({c.code})</span>
          </dd>
          {(c.contactName || c.mobile) && (
            <>
              <dt className="text-ink-muted">Contact</dt>
              <dd>{[c.contactName, c.mobile && prettyPhone(c.mobile)].filter(Boolean).join(' · ')}</dd>
            </>
          )}
          {c.address && (
            <>
              <dt className="text-ink-muted">Address</dt>
              <dd>{c.address}</dd>
            </>
          )}
        </dl>
      ) : (
        !editing && <p className="text-sm text-ink-muted">No consignee on this shipment.</p>
      )}

      {editing && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-line p-4">
          <ConsigneePicker
            consigneeId={next?.id ?? ''}
            label={next ? `${next.name} (${next.code})` : ''}
            error={errors.consigneeId}
            onPick={(x) => {
              setNext(x);
              setErrors({});
            }}
          />
          {c && (
            <TextField
              label="Reason for the change"
              required
              value={reason}
              error={errors.reason}
              onChange={(e) => {
                setReason(e.target.value);
                setErrors((x) => ({ ...x, reason: '' }));
              }}
              placeholder="e.g. Receiving moved to the Hosur plant"
            />
          )}
          <div className="flex flex-wrap gap-2.5">
            <Button size="sm" loading={busy} disabled={!next && !c} onClick={save}>
              {next ? 'Save consignee' : 'Remove consignee'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setEditing(false); setNext(null); setErrors({}); }}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {receipt && <ReceiptSummary tripId={trip.id} receipt={receipt} />}
    </Card>
  );
}

function ReceiptSummary({ tripId, receipt: r }: { tripId: string; receipt: ConsigneeReceipt }) {
  return (
    <div className="mt-4 border-t border-line-faint pt-4" data-testid="consignee-receipt">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Consignee receipt</h3>
        {r.decision === 'ACCEPTED' && <Chip tone="success">Accepted</Chip>}
        {r.decision === 'REJECTED' && <Chip tone="danger">Rejected</Chip>}
        {!r.decision && r.readyAt && <Chip tone="progress">Ready to receive</Chip>}
      </div>
      <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
        {r.readyAt && (
          <>
            <dt className="text-ink-muted">Ready</dt>
            <dd>
              {at(r.readyAt)}
              {r.readinessNote ? ` · ${r.readinessNote}` : ''}
            </dd>
          </>
        )}
        {r.receivedAt && (
          <>
            <dt className="text-ink-muted">Received</dt>
            <dd>
              {at(r.receivedAt)}
              {r.receivedQty != null ? ` · ${r.receivedQty} received` : ''}
              {r.shortageQty ? ` · ${r.shortageQty} short` : ''}
              {r.damagedQty ? ` · ${r.damagedQty} damaged` : ''}
            </dd>
          </>
        )}
        {r.rejectReason && (
          <>
            <dt className="text-ink-muted">Rejected because</dt>
            <dd>{r.rejectReason}</dd>
          </>
        )}
        {r.remarks && (
          <>
            <dt className="text-ink-muted">Remarks</dt>
            <dd>{r.remarks}</dd>
          </>
        )}
        {r.confirmedAt && (
          <>
            <dt className="text-ink-muted">Confirmed</dt>
            <dd>
              {at(r.confirmedAt)}
              {r.confirmedBy ? ` by ${r.confirmedBy}` : ''}
            </dd>
          </>
        )}
        {r.photos.length > 0 && (
          <>
            <dt className="text-ink-muted">Photos</dt>
            <dd className="flex flex-wrap gap-3">
              {r.photos.map((p, i) => (
                <AuthFileLink key={p.id} path={`/trips/${tripId}/receipt/photos/${p.id}`}>
                  Photo {i + 1}
                </AuthFileLink>
              ))}
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}
