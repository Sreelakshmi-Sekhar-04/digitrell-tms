'use client';

import { useState, type FormEvent } from 'react';
import { useCall } from '@/hooks/useCall';
import { dateTimeIST, localToIso } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { ChoiceChips } from '@/components/ui/Choice';
import { AuthFileLink } from '@/components/field/AuthFileLink';
import type { ConsigneeShipmentDetail } from '@/types/field.types';

/**
 * The consignee's own steps: ready to receive, then confirm the receipt (time, quantity, shortage, damage, photos,
 * remarks, accept or reject with a reason). Separate from the driver's "Delivered"; final once confirmed.
 */
export function ReceiptPanel({ s, onDone }: { s: ConsigneeShipmentDetail; onDone: () => void }) {
  const call = useCall(onDone);
  const photoCall = useCall(onDone);
  const [note, setNote] = useState('');
  // "Now" for a datetime-local input, in the browser's own time zone (localToIso reads it back the same way).
  const [receivedAt, setReceivedAt] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
  const [qty, setQty] = useState(String(s.driverDelivery?.goodQty ?? s.cargo.totalPackages ?? ''));
  const [short, setShort] = useState('0');
  const [damaged, setDamaged] = useState('0');
  const [remarks, setRemarks] = useState('');
  const [decision, setDecision] = useState('ACCEPTED');
  const [reason, setReason] = useState('');
  const r = s.receipt;
  const base = `/consignee/shipments/${s.id}`;

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    call.run(
      `${base}/confirm`,
      {
        receivedAt: localToIso(receivedAt),
        receivedQty: qty === '' ? '' : Number(qty),
        shortageQty: Number(short || 0),
        damagedQty: Number(damaged || 0),
        remarks: remarks || undefined,
        decision,
        rejectReason: decision === 'REJECTED' ? reason : undefined,
      },
      decision === 'REJECTED' ? 'Delivery rejected. The shipper has been told.' : 'Receipt confirmed. Thank you.',
    );
  };
  const addPhoto = (file: File | undefined) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('photo', file);
    photoCall.run(`${base}/photos`, fd, 'Photo added.');
  };

  return (
    <Card className="flex flex-col gap-3 border-brand p-4" aria-label="Your receipt">
      <h2 className="text-base font-semibold">Your receipt</h2>
      {r?.readyAt && (
        <p className="text-sm">
          Marked ready {dateTimeIST(r.readyAt)}
          {r.readinessNote ? ` — “${r.readinessNote}”` : ''}
        </p>
      )}

      {r?.confirmedAt ? (
        <div className="text-sm">
          <p className="font-semibold">
            {r.decision === 'REJECTED' ? 'You rejected this delivery' : 'You accepted this delivery'} on {dateTimeIST(r.confirmedAt)}
          </p>
          <p>
            Received {r.receivedQty} at {r.receivedAt ? dateTimeIST(r.receivedAt) : '—'}
            {r.shortageQty ? `, ${r.shortageQty} short` : ''}
            {r.damagedQty ? `, ${r.damagedQty} damaged` : ''}
          </p>
          {r.remarks && <p>Remarks: {r.remarks}</p>}
          {r.rejectReason && <p>Reason: {r.rejectReason}</p>}
        </div>
      ) : (
        <>
          {s.canMarkReady && (
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); call.run(`${base}/ready`, { note: note || undefined }, 'Marked ready to receive.'); }}>
              <div className="flex-1">
                <TextField label="Note for the driver" optional value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Use gate 2, dock 3" />
              </div>
              <Button type="submit" variant="secondary" loading={call.busy}>
                {r?.readyAt ? 'Update' : 'Ready to receive'}
              </Button>
            </form>
          )}
          {s.canConfirm ? (
            <form className="flex flex-col gap-3 border-t border-line pt-3" onSubmit={confirm} aria-label="Confirm receipt">
              <TextField label="Received at" type="datetime-local" required value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} error={call.fields.receivedAt} />
              <div className="grid grid-cols-3 gap-2">
                <TextField label="Quantity received" required inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} error={call.fields.receivedQty} />
                <TextField label="Short" inputMode="numeric" value={short} onChange={(e) => setShort(e.target.value)} error={call.fields.shortageQty} />
                <TextField label="Damaged" inputMode="numeric" value={damaged} onChange={(e) => setDamaged(e.target.value)} error={call.fields.damagedQty} />
              </div>
              <TextField label="Remarks" optional value={remarks} onChange={(e) => setRemarks(e.target.value)} error={call.fields.remarks} help="Required when anything is short or damaged." />
              <div>
                <label htmlFor="receipt-photo" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">
                  Add a photo of shortage or damage <span className="font-normal text-ink-muted">(optional)</span>
                </label>
                <input id="receipt-photo" type="file" accept="image/*,application/pdf" capture="environment" onChange={(e) => addPhoto(e.target.files?.[0])} className="block w-full text-sm" />
                {photoCall.error && <p role="alert" className="mt-1 text-xs font-semibold text-tone-danger">{photoCall.error}</p>}
              </div>
              <ChoiceChips
                label="Your decision"
                required
                options={[
                  { value: 'ACCEPTED', label: 'Accept delivery' },
                  { value: 'REJECTED', label: 'Reject delivery' },
                ]}
                value={decision}
                onChange={setDecision}
                error={call.fields.decision}
              />
              {decision === 'REJECTED' && (
                <TextField label="Reason for rejecting" required value={reason} onChange={(e) => setReason(e.target.value)} error={call.fields.rejectReason} />
              )}
              <Button type="submit" loading={call.busy} variant={decision === 'REJECTED' ? 'danger' : 'primary'}>
                {decision === 'REJECTED' ? 'Reject delivery' : 'Confirm receipt'}
              </Button>
            </form>
          ) : (
            !s.canMarkReady && <p className="text-sm text-ink-muted">You can confirm once the truck has arrived.</p>
          )}
        </>
      )}
      {r && r.photos.length > 0 && (
        <ul aria-label="Receipt photos" className="flex flex-wrap gap-3 text-sm">
          {r.photos.map((p, i) => (
            <li key={p.id}>
              <AuthFileLink path={`${base}/photos/${p.id}`}>Photo {i + 1}</AuthFileLink>
            </li>
          ))}
        </ul>
      )}
      {call.error && (
        <p role="alert" className="text-sm font-semibold text-tone-danger">
          {call.error}
        </p>
      )}
    </Card>
  );
}
