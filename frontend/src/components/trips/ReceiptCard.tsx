'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { can } from '@/utils/auth.utils';
import { dateTimeIST } from '@/utils/date.utils';
import { openShipperFile } from '@/utils/document.utils';
import { useTripAction } from '@/hooks/useTripAction';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { ReceiptEntryForm } from '@/components/consignee/ReceiptForm';
import type { TripPanelProps } from '@/types/trip.types';

/**
 * The consignee's own receipt, kept apart from the driver's Delivered status and from the POD decision:
 * sent, received and the difference, the outcome, photos, and the discrepancy until a shipper user resolves it.
 * With no receipt yet, a shipper user can record it on the consignee's behalf.
 */
export function ReceiptCard({ trip, onChanged }: TripPanelProps) {
  const { user } = useAuth();
  const { busy, run } = useTripAction(onChanged);
  const [recording, setRecording] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const r = trip.receipt;

  if (!r) {
    if (!trip.canRecordReceipt || !can(user, 'delivery.record_receipt')) return null;
    return (
      <Card className="p-5" aria-label="Consignee receipt">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Consignee receipt</h2>
          {!recording && (
            <Button size="sm" variant="secondary" onClick={() => setRecording(true)}>
              Record receipt
            </Button>
          )}
        </div>
        <p className="mt-1.5 text-sm text-ink-muted">
          {trip.consignee?.name ?? 'The consignee'} has not confirmed receipt yet. If they cannot use the portal, record
          what they told you.
        </p>
        {recording && (
          <div className="mt-4">
            <ReceiptEntryForm
              expected={trip.expected.expectedQty}
              unit={trip.expected.unit}
              endpoint={`/trips/${trip.id}/receipt`}
              intro="You are recording this for the consignee. It is marked as recorded by the shipper."
              doneText="It is marked as recorded by you."
              onDone={() => {
                setRecording(false);
                onChanged();
              }}
            />
          </div>
        )}
      </Card>
    );
  }

  const open = r.discrepancyStatus === 'OPEN';
  const noun = r.unit ?? 'units';
  const resolve = async () => {
    if (!note.trim()) return setNoteError('Say how it was settled.');
    const f = await run('resolve', `/trips/${trip.id}/receipt/resolve`, { note: note.trim() }, { title: 'Discrepancy resolved.' });
    if (f.note) return setNoteError(f.note);
    setResolving(false);
    setNote('');
  };

  return (
    <Card className="p-5" aria-label="Consignee receipt">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Consignee receipt</h2>
        <span className="flex flex-wrap items-center gap-2">
          {r.discrepancyStatus && <Chip tone={open ? 'danger' : 'success'}>{open ? 'Discrepancy open' : 'Resolved'}</Chip>}
          <Chip tone={r.outcome === 'ACCEPTED' ? 'success' : r.outcome === 'REJECTED' ? 'danger' : 'action'}>{r.label}</Chip>
        </span>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm sm:grid-cols-4">
        <Fact label="Sent">{r.expectedQty != null ? `${r.expectedQty} ${noun}` : '—'}</Fact>
        <Fact label="Received">{r.outcome === 'REJECTED' ? 'Rejected' : r.receivedQty != null ? `${r.receivedQty} ${noun}` : '—'}</Fact>
        <Fact label="Difference">{r.differenceQty == null || r.outcome === 'REJECTED' ? '—' : r.differenceQty === 0 ? 'None' : `${r.differenceQty} short`}</Fact>
        <Fact label="Short / damaged / wrong">
          {r.shortQty ?? 0} / {r.damagedQty ?? 0} / {r.wrongQty ?? 0}
        </Fact>
        <Fact label="Received by">{[r.receiverName, r.receiverContact].filter(Boolean).join(' · ') || '—'}</Fact>
        <Fact label="Received at">{r.receivedAt ? dateTimeIST(r.receivedAt) : '—'}</Fact>
        <Fact label="Recorded">
          {r.confirmedAt ? dateTimeIST(r.confirmedAt) : '—'}
          {r.onBehalf ? ' (by you, for the consignee)' : ''}
        </Fact>
      </dl>
      {r.remarks && <p className="mt-2 text-sm">{r.remarks}</p>}
      {r.rejectReason && <p className="mt-1 text-sm">Rejected: {r.rejectReason}</p>}
      {trip.receiptFiles.length > 0 && (
        <ul aria-label="Receipt photos" className="mt-3 flex flex-wrap gap-2">
          {trip.receiptFiles.map((f) => (
            <li key={f.id}>
              <Button size="sm" variant="secondary" onClick={() => openShipperFile(f.url)}>
                {f.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {r.discrepancyStatus === 'RESOLVED' && (
        <p className="mt-3 text-sm text-ink-muted">
          Resolved{r.resolvedBy ? ` by ${r.resolvedBy}` : ''}
          {r.resolvedAt ? ` on ${dateTimeIST(r.resolvedAt)}` : ''}
          {r.resolutionNote ? ` — ${r.resolutionNote}` : ''}
        </p>
      )}
      {open && can(user, 'delivery.resolve_discrepancy') && (
        <Button className="mt-3" variant="secondary" onClick={() => setResolving(true)}>
          Resolve discrepancy
        </Button>
      )}
      <p className="mt-3 text-xs text-ink-muted">
        This is the consignee’s confirmation, separate from the driver marking the load delivered and from the POD.
      </p>
      <Dialog
        open={resolving}
        title="Resolve this discrepancy"
        onClose={() => setResolving(false)}
        actions={
          <>
            <Button variant="secondary" data-autofocus onClick={() => setResolving(false)}>
              Not yet
            </Button>
            <Button loading={busy === 'resolve'} onClick={resolve}>
              Mark resolved
            </Button>
          </>
        }
      >
        <TextField
          label="How was it settled?"
          required
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            setNoteError('');
          }}
          error={noteError}
          placeholder="e.g. Carrier credited the damaged cartons"
        />
      </Dialog>
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}
