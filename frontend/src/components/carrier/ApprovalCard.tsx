'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import type { CarrierApproval } from '@/types/carrier.types';

/** A decision waiting for you. Invoices above the limit (owner) and driver advances above the limit (owner or accounts, never the person who gave it) can be approved or rejected with a reason. */
export function ApprovalCard({ a, onDecided }: { a: CarrierApproval; onDecided?: () => void }) {
  const toast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const advance = a.kind === 'DRIVER_ADVANCE';
  const decide = async (approve: boolean) => {
    setBusy(true);
    setError('');
    try {
      await api(`/carrier/approvals/${a.id}/${approve ? 'approve' : 'reject'}`, {
        method: 'POST',
        json: approve ? undefined : { reason },
      });
      toast({
        tone: 'success',
        title: advance
          ? approve
            ? 'Approved. The advance now counts as paid.'
            : 'Rejected. The advance will not be paid.'
          : approve
            ? 'Approved. The invoice went to the shipper.'
            : 'Rejected. The sender can fix it and send again.',
      });
      onDecided?.();
    } catch (err) {
      setError(formErrors(err).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="p-4 sm:p-5" data-testid="approval-card">
      <div className="text-[13px] font-semibold text-ink-muted">
        {a.kindLabel} · {a.ref}
      </div>
      <div className="mt-1 font-semibold">{a.summary}</div>
      <div className="mt-1 text-sm text-ink-muted">{a.reason}</div>
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-[#7A1616]">
          {error}
        </p>
      )}
      {advance && a.ownRequest && (
        <p className="mt-2 text-[13px] font-semibold text-ink-soft">
          You gave this advance, so the owner or accounts must approve it. You can cancel it on the shipment.
        </p>
      )}
      {(a.kind === 'INVOICE' || (advance && !a.ownRequest)) && onDecided && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {rejecting ? (
            <>
              <div className="w-full max-w-sm">
                <TextField
                  label="Why are you rejecting it"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
              <Button variant="danger" loading={busy} onClick={() => decide(false)}>
                Reject
              </Button>
              <Button variant="ghost" onClick={() => setRejecting(false)}>
                Back
              </Button>
            </>
          ) : (
            <>
              <Button loading={busy} onClick={() => decide(true)}>
                {advance ? 'Approve and pay' : 'Approve and send'}
              </Button>
              <Button variant="secondary" onClick={() => setRejecting(true)}>
                Reject
              </Button>
              {a.tripId && (
                <Link href={`/carrier/shipments/${a.tripId}`} className="text-sm font-semibold text-brand-dark underline">
                  Open shipment
                </Link>
              )}
            </>
          )}
        </div>
      )}
    </Card>
  );
}
