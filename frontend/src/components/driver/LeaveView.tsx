'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { useApi } from '@/hooks/useApi';
import { useIsLg } from '@/hooks/useMediaQuery';
import { BottomSheet, SectionLabel } from '@/components/driver/DriverParts';
import { useDriverForm } from '@/hooks/useDriverUpload';
import { useOneAtATime } from '@/hooks/useDriverTrip';
import { LEAVE_STATUS_UI } from '@/constants/driver.constants';
import { cancelLeave, requestLeave } from '@/utils/driver.api';
import { istDate } from '@/utils/date.utils';
import { prettyDate } from '@/utils/format.utils';
import type { DriverLeaveRow } from '@/types/driver.types';

/** Ask for leave and see every request with its answer. A request can be taken back while it waits. */
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
const MUTED = new Set(['CANCELLED', 'REJECTED']);

export function LeaveView({ prefill }: { prefill?: { date: string; n: number } | null }) {
  const toast = useToast();
  const { data, loading, error, reload } = useApi<{ leaves: DriverLeaveRow[] }>('/driver/leaves');
  const f = useDriverForm();
  const { busy: cancelling, run } = useOneAtATime();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [asking, setAsking] = useState(false);
  const lg = useIsLg();
  const today = istDate();
  const closeSheet = useCallback(() => setAsking(false), []);
  useEffect(() => {
    if (!prefill) return;
    setFrom(prefill.date);
    setTo(prefill.date);
    setAsking(true);
  }, [prefill]);

  const send = async () => {
    if (await f.submit(() => requestLeave({ from, to: to || from, reason }))) {
      toast({ tone: 'success', title: 'Leave requested.', text: 'Your transporter will answer here.' });
      setFrom('');
      setTo('');
      setReason('');
      setAsking(false);
      reload();
    }
  };
  const cancel = async (id: string) => {
    const msg = await run(() => cancelLeave(id));
    setCancelError(msg);
    if (!msg) {
      toast({ tone: 'success', title: 'Request cancelled.' });
      reload();
    }
  };

  const form = (
    <div data-testid="leave-form">
      <div className="grid grid-cols-2 gap-3">
        <TextField label="First day" type="date" min={istDate()} value={from} onChange={(e) => setFrom(e.target.value)} error={f.fields.from} />
        <TextField label="Last day" type="date" min={from || istDate()} value={to} onChange={(e) => setTo(e.target.value)} error={f.fields.to} />
      </div>
      <div className="mt-3">
        <TextField label="Reason" optional value={reason} onChange={(e) => setReason(e.target.value)} error={f.fields.reason} maxLength={200} />
      </div>
      {f.message && <p role="alert" className="mt-2 text-sm font-semibold text-tone-danger">{f.message}</p>}
      <Button className="mt-3 w-full" loading={f.busy} onClick={send} data-testid="leave-send">
        Send request
      </Button>
    </div>
  );

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6">
    <div className="flex flex-col gap-3">
      {!lg && (
        <Button className="w-full" onClick={() => setAsking(true)}>
          + Ask for leave
        </Button>
      )}
      {loading && !data ? (
        <Skeleton lines={3} />
      ) : !data ? (
        <p role="alert" className="text-sm text-tone-danger">{error}</p>
      ) : data.leaves.length === 0 ? (
        <Card>
          <EmptyState title="No leave yet">Your requests and the answers from your transporter show here.</EmptyState>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {cancelError && <p role="alert" className="text-sm font-semibold text-tone-danger">{cancelError}</p>}
          {[
            { key: 'upcoming', title: 'Upcoming', rows: data.leaves.filter((l) => !MUTED.has(l.status) && l.to >= today) },
            { key: 'past', title: 'Past', rows: data.leaves.filter((l) => MUTED.has(l.status) || l.to < today) },
          ].map(({ key, title, rows }) =>
            rows.length === 0 && key === 'past' ? null : (
              <section key={key} aria-label={title} data-testid={`leave-${key}`}>
                <SectionLabel>{title}</SectionLabel>
                {rows.length === 0 ? (
                  <p className="rounded-card border border-dashed border-line bg-surface p-3 text-sm text-ink-muted">No upcoming leave. Tap Ask for leave when you need days off.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {rows.map((l) => {
                      const ui = LEAVE_STATUS_UI[l.status];
                      const n = days(l.from, l.to);
                      return (
                        <li key={l.id} data-testid="leave-row" className={`rounded-card border border-line bg-surface p-3 ${MUTED.has(l.status) ? 'opacity-75' : ''}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className={`text-base font-semibold ${l.status === 'CANCELLED' ? 'text-ink-muted line-through' : ''}`}>
                                {l.from === l.to ? prettyDate(l.from) : `${prettyDate(l.from)} to ${prettyDate(l.to)}`}
                              </p>
                              <p className="text-xs text-ink-muted">{n} {n === 1 ? 'day' : 'days'}</p>
                            </div>
                            <Chip tone={ui.tone}>{ui.label}</Chip>
                          </div>
                          {l.reason && <p className="mt-1 break-words text-sm text-ink-soft">{l.reason.replace(/^DEMO leave: /, '')}</p>}
                          {l.status === 'REJECTED' && l.rejectReason && <p className="mt-1 text-sm font-semibold text-tone-danger">Reason: {l.rejectReason}</p>}
                          {l.status === 'PENDING' && (
                            <Button size="sm" variant="danger" className="mt-2 min-h-[44px]" loading={cancelling} onClick={() => cancel(l.id)}>
                              Cancel request
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ),
          )}
        </div>
      )}
    </div>
    {lg && (
      <Card className="sticky top-8 p-4">
        <SectionLabel>Ask for leave</SectionLabel>
        {form}
      </Card>
    )}
    <BottomSheet open={asking && !lg} title="Ask for leave" onClose={closeSheet}>
      {form}
    </BottomSheet>
    </div>
  );
}
