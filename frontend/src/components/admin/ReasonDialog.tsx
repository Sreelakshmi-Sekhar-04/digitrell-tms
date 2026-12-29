'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { TextField } from '@/components/ui/Field';

/** Asks staff for the reason (5+ characters) that goes into the audit log, then calls `onConfirm(reason)`. Shows the server's error and keeps what was typed. */
export function ReasonDialog({
  open,
  title,
  intro,
  confirmLabel,
  children,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  intro?: string;
  confirmLabel: string;
  /** Extra fields shown above the reason (a form that needs a reason). */
  children?: ReactNode;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<string | void>;
}) {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setErr('');
  }, [open]);
  const go = async () => {
    const r = reason.trim();
    if (r.length < 5) return setErr('Say why (5+ characters). It is written to the audit log.');
    setBusy(true);
    const problem = await onConfirm(r);
    setBusy(false);
    if (problem) setErr(problem);
    else setReason('');
  };
  return (
    <Dialog
      open={open}
      title={title}
      onClose={onClose}
      actions={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus>
            Cancel
          </Button>
          <Button loading={busy} onClick={go} data-testid="reason-confirm">
            {confirmLabel}
          </Button>
        </>
      }
    >
      {intro && <p className="text-sm text-ink-muted">{intro}</p>}
      {children}
      <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} error={err} maxLength={500} data-testid="reason-input" onKeyDown={(e) => e.key === 'Enter' && void go()} />
    </Dialog>
  );
}
