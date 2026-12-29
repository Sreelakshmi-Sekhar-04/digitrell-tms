'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { COMPANY_STATE_UI } from '@/constants/admin.constants';
import { adminApi, errorText, fieldErrors } from '@/utils/admin.utils';
import type { CompanyDetail } from '@/types/admin.types';

/** Suspend (reason required, with its effect spelled out) or reactivate. Staff never decide anything on the customer's behalf. */
export function StatusTab({ data, canWrite, reload }: { data: CompanyDetail; canWrite: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const c = data.company;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const waiting = data.suspendImpact.waitingShipments;

  const run = async (path: 'suspend' | 'reactivate') => {
    setBusy(true);
    setErr('');
    try {
      await adminApi(`/companies/${c.id}/${path}`, { method: 'POST', json: path === 'suspend' ? { reason } : undefined });
      toast({ tone: 'success', title: path === 'suspend' ? `${c.name} is suspended.` : `${c.name} is active again.` });
      setOpen(false);
      setReason('');
      await reload();
    } catch (e) {
      setErr(fieldErrors(e).reason ?? errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const suspended = c.state === 'SUSPENDED';
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <p className="text-sm">
        Current state: <b data-testid="state-label">{COMPANY_STATE_UI[c.state].label}</b>
        {suspended && c.suspendedReason ? ` (reason: ${c.suspendedReason})` : ''}
      </p>
      {suspended ? (
        <>
          <p className="text-sm text-ink-muted">Reactivating lets its users sign in again with their own passwords. It goes back to the status it had before.</p>
          {canWrite && (
            <div>
              <Button loading={busy} onClick={() => run('reactivate')} data-testid="reactivate">
                Reactivate account
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="rounded-btn bg-tone-neutral-bg p-3 text-sm" data-testid="suspend-impact">
            <b>If you suspend this account:</b>
            <ul className="mt-1 list-disc pl-5 text-ink-muted">
              <li>Its users are signed out now and cannot sign in.</li>
              {c.type === 'CARRIER' && <li>It is not offered any new load.</li>}
              {c.type === 'CARRIER' && (
                <li data-testid="impact-waiting">
                  {waiting === 0 ? 'No shipments are waiting on this carrier.' : `${waiting} shipment${waiting === 1 ? '' : 's'} waiting on this carrier will be notified; the shipper chooses another carrier.`}
                </li>
              )}
              <li>Nothing is cancelled or decided for them.</li>
            </ul>
          </div>
          {canWrite ? (
            <div>
              <Button variant="danger" onClick={() => setOpen(true)} data-testid="suspend-open">
                Suspend account
              </Button>
            </div>
          ) : (
            <p className="text-xs text-ink-muted">Support staff can look but not change.</p>
          )}
        </>
      )}
      <Dialog
        open={open}
        title={`Suspend ${c.name}?`}
        onClose={() => setOpen(false)}
        actions={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} data-autofocus>
              Keep active
            </Button>
            <Button variant="danger" loading={busy} onClick={() => run('suspend')} data-testid="suspend-confirm">
              Suspend
            </Button>
          </>
        }
      >
        <TextField label="Reason (shown in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} error={err} data-testid="suspend-reason" />
      </Dialog>
    </div>
  );
}
