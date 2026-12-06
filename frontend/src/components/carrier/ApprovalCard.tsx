'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { DecisionShell, outlineBtn } from '@/components/dashboard/DecisionShell';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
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
  const canAct = (a.kind === 'INVOICE' || (advance && !a.ownRequest)) && onDecided;
  const form = canAct && rejecting && (
    <div className="flex flex-wrap items-end gap-3">
      <div className="w-full max-w-sm">
        <TextField label="Why are you rejecting it" required value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <Button variant="danger" loading={busy} onClick={() => decide(false)}>
        Reject
      </Button>
      <Button variant="ghost" onClick={() => setRejecting(false)}>
        Back
      </Button>
    </div>
  );
  const notes = (error || (advance && a.ownRequest)) && (
    <div className="flex flex-col gap-2">
      {error && (
        <p role="alert" className="text-sm font-semibold text-[#7A1616]">
          {error}
        </p>
      )}
      {advance && a.ownRequest && (
        <p className="text-[13px] font-semibold text-ink-soft">
          You gave this advance, so the owner or accounts must approve it. You can cancel it on the shipment.
        </p>
      )}
      {form}
    </div>
  );
  const shipmentHref = a.tripId ? `/carrier/shipments/${a.tripId}` : undefined;
  return (
    <DecisionShell
      testId="approval-card"
      icon={advance ? 'coins' : a.kind === 'INVOICE' ? 'receipt' : 'alert'}
      tint={advance ? 'orange' : a.kind === 'INVOICE' ? 'teal' : 'blue'}
      kind={`${a.kindLabel} · ${a.ref}`}
      title={a.summary}
      sub={a.reason}
      amount={a.amount != null ? rupees(a.amount) : undefined}
      waiting={`Waiting ${ago(a.createdAt)}`}
      footer={notes || undefined}
      actions={
        canAct ? (
          rejecting ? undefined : (
            <>
              <Button size="sm" loading={busy} onClick={() => decide(true)}>
                {advance ? 'Approve and pay' : 'Approve and send'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setRejecting(true)}>
                Reject
              </Button>
              {shipmentHref && (
                <Link href={shipmentHref} className="text-sm font-semibold text-brand-dark underline">
                  Open shipment
                </Link>
              )}
            </>
          )
        ) : !onDecided ? (
          <Link href="/carrier/approvals" className={outlineBtn}>
            Review
          </Link>
        ) : undefined
      }
    />
  );
}
