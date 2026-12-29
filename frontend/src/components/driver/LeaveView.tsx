'use client';

import { useCallback, useState } from 'react';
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
export function LeaveView() {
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
  const closeSheet = useCallback(() => setAsking(false), []);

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
        <ul className="flex flex-col gap-2">
          {cancelError && <li role="alert" className="text-sm font-semibold text-tone-danger">{cancelError}</li>}
          {data.leaves.map((l) => {
            const ui = LEAVE_STATUS_UI[l.status];
            return (
              <li key={l.id} data-testid="leave-row" className="rounded-card border border-line bg-surface p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold">
                    {l.from === l.to ? prettyDate(l.from) : `${prettyDate(l.from)} to ${prettyDate(l.to)}`}
                  </span>
                  <Chip tone={ui.tone}>{ui.label}</Chip>
                </div>
                {l.reason && <p className="mt-1 break-words text-sm text-ink-soft">{l.reason.replace(/^DEMO leave: /, '')}</p>}
                {l.status === 'REJECTED' && l.rejectReason && <p className="mt-1 text-sm font-semibold text-tone-danger">Reason: {l.rejectReason}</p>}
                {l.status === 'PENDING' && (
                  <Button size="sm" variant="danger" className="mt-2" loading={cancelling} onClick={() => cancel(l.id)}>
                    Cancel request
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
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
