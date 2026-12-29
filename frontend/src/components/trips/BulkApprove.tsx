'use client';

import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Icon } from '@/components/ui/Icon';
import { rupees } from '@/utils/format.utils';
import type { ApprovalItem } from '@/types/approval.types';

type Result = { ok: boolean; message?: string };
/** An invoice whose checks failed (the server's reason starts with "Check:"). Approving it overrides the checks. */
export const hasFailedCheck = (a: ApprovalItem) => a.kind === 'PAYMENT' && !!a.reason?.startsWith('Check:');
const total = (items: ApprovalItem[]) => items.reduce((sum, a) => sum + a.amount, 0);

/**
 * "Approve 3 selected · ₹98,200": one dialog lists every item and the total, then each is approved one by one with the
 * same call as the row's Approve button (the server checks each), and the dialog says what happened to each.
 */
export function BulkApprove({ items, onDone }: { items: ApprovalItem[]; onDone: () => void }) {
  // The items the open dialog is about: a copy, so the list reloading underneath cannot change them.
  const [batch, setBatch] = useState<ApprovalItem[] | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [running, setRunning] = useState(false);
  const finished = !!batch && !running && batch.every((a) => results[a.id]);
  const approved = Object.values(results).filter((r) => r.ok).length;

  const close = () => {
    if (running) return;
    setBatch(null);
    if (Object.keys(results).length) onDone();
    setResults({});
  };

  const run = async () => {
    if (!batch) return;
    setRunning(true);
    for (const a of batch) {
      try {
        await api(`/approvals/${a.id}/approve`, { method: 'POST' });
        setResults((r) => ({ ...r, [a.id]: { ok: true } }));
      } catch (err) {
        setResults((r) => ({ ...r, [a.id]: { ok: false, message: err instanceof ApiError ? err.body.message : 'Could not approve.' } }));
      }
    }
    setRunning(false);
    window.dispatchEvent(new Event('dtms:approvals-changed'));
  };

  return (
    <>
      {items.length > 0 && (
        <Button size="sm" onClick={() => setBatch(items)}>
          Approve {items.length} selected · {rupees(total(items))}
        </Button>
      )}
      <Dialog
        open={!!batch}
        title={
          finished
            ? `${approved} of ${batch!.length} approved`
            : `Approve ${batch?.length ?? 0} ${batch?.length === 1 ? 'item' : 'items'}?`
        }
        onClose={close}
        actions={
          finished ? (
            <Button onClick={close} data-autofocus>
              Done
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={close} disabled={running} data-autofocus>
                Cancel
              </Button>
              <Button onClick={run} loading={running}>
                Approve {batch?.length}
              </Button>
            </>
          )
        }
      >
        <ul className="divide-y divide-line-faint text-sm" aria-label="Items to approve">
          {(batch ?? []).map((a) => {
            const r = results[a.id];
            return (
              <li key={a.id} className="flex items-start justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="font-semibold">{a.ref}</span> <span className="text-ink-muted">· {a.kindLabel}</span>
                  <span className="block text-xs text-ink-muted">{a.summary}</span>
                  {hasFailedCheck(a) && (
                    <span className="mt-0.5 flex items-start gap-1 text-xs font-semibold text-tone-danger">
                      <Icon name="alert" size={14} />
                      {a.reason}
                    </span>
                  )}
                  {r && (
                    <span className={`mt-0.5 flex items-start gap-1 text-xs font-semibold ${r.ok ? 'text-tone-success' : 'text-tone-danger'}`}>
                      <Icon name={r.ok ? 'check' : 'alert'} size={14} />
                      {r.ok ? 'Approved' : `Not approved: ${r.message}`}
                    </span>
                  )}
                </span>
                <span className="tabular whitespace-nowrap font-semibold">{rupees(a.amount)}</span>
              </li>
            );
          })}
        </ul>
        <p className="flex justify-between border-t border-line pt-2 text-sm font-semibold">
          <span>Total</span>
          <span className="tabular">{rupees(total(batch ?? []))}</span>
        </p>
      </Dialog>
    </>
  );
}
