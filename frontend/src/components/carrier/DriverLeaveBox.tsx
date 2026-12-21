'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { dateShort } from '@/utils/date.utils';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';

interface Leave {
  id: string;
  from: string;
  to: string;
  reason: string | null;
}

/** A driver's leave in the Drivers drawer: the upcoming days away, with Cancel, and Mark leave (from, to, reason). */
export function DriverLeaveBox({ driverId, canManage, onChanged }: { driverId: string; canManage: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [rows, setRows] = useState<Leave[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [clash, setClash] = useState(false);
  const [busy, setBusy] = useState(false);
  const url = `/carrier/fleet/drivers/${driverId}/leave`;

  const load = useCallback(async () => {
    try {
      setRows((await api<{ leave: Leave[] }>(url)).leave);
    } catch {
      setRows([]);
    }
  }, [url]);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (force = false) => {
    setBusy(true);
    setError('');
    try {
      await api(url, { method: 'POST', json: { from, to: to || from, reason, ...(force ? { force: true } : {}) } });
      toast({ tone: 'success', title: 'Leave saved.', text: 'The driver is not offered for those days.' });
      setFrom('');
      setTo('');
      setReason('');
      setClash(false);
      await load();
      onChanged();
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.body.fields ? Object.values(e.body.fields).join(' ') && e.body.message : e.body.message);
        if (e.body.fields?.from || e.body.fields?.to) setError(Object.values(e.body.fields).join(' '));
        setClash(e.body.code === 'DRIVER_HAS_TRIPS');
      } else setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (id: string) => {
    try {
      await api(`${url}/${id}`, { method: 'DELETE' });
      toast({ tone: 'success', title: 'Leave cancelled.' });
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError ? e.body.message : 'Something went wrong. Please try again.');
    }
  };

  const input = 'min-h-[44px] rounded-btn border border-line-strong px-3 text-sm';
  return (
    <section aria-label="Leave" data-testid="driver-leave" className="mt-5 rounded-xl border border-line p-4">
      <h3 className="text-sm font-semibold">Leave</h3>
      {rows.length === 0 ? (
        <p className="mt-1 text-sm text-ink-muted">No leave planned.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1.5" data-testid="driver-leave-list">
          {rows.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                <strong>{l.from === l.to ? dateShort(l.from) : `${dateShort(l.from)} – ${dateShort(l.to)}`}</strong>
                {l.reason ? <span className="text-ink-muted"> · {l.reason}</span> : null}
              </span>
              {canManage && (
                <Button type="button" size="sm" variant="ghost" onClick={() => cancel(l.id)} aria-label={`Cancel leave from ${l.from}`}>
                  Cancel
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs text-ink-muted">
            From
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="leave-from" className={input} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-ink-muted">
            To
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} data-testid="leave-to" className={input} />
          </label>
          <label className="flex min-w-[160px] flex-1 flex-col gap-1 text-xs text-ink-muted">
            Reason (optional)
            <input type="text" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="leave-reason" className={input} />
          </label>
          <Button type="button" variant="secondary" loading={busy} disabled={!from} onClick={() => save(false)} data-testid="leave-save">
            Mark leave
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-tone-danger">
          {error}{' '}
          {clash && (
            <button type="button" className="font-semibold underline" onClick={() => save(true)} data-testid="leave-force">
              Save anyway
            </button>
          )}
        </p>
      )}
    </section>
  );
}
