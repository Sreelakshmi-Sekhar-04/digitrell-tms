'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { dateShort, timeIST } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { useToast } from '@/components/ui/Toast';
import { AuthFileLink } from '@/components/field/AuthFileLink';
import type { DriverReport } from '@/types/consignee.types';

const at = (iso: string) => `${dateShort(iso)}, ${timeIST(iso)}`;

/**
 * Problems the driver reported from the driver app. The shipper desk sees them; the carrier desk
 * (canAcknowledge) also acknowledges them. `fileBase` is the trip/load path that serves the photo.
 */
export function DriverReportsCard({
  reports,
  fileBase,
  canAcknowledge = false,
  onChanged,
}: {
  reports: DriverReport[] | undefined;
  fileBase: string;
  canAcknowledge?: boolean;
  onChanged?: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  if (!reports?.length) return null;

  const acknowledge = async (id: string) => {
    setBusy(id);
    try {
      await api(`/carrier/driver-reports/${id}/acknowledge`, { method: 'POST' });
      toast({ tone: 'success', title: 'Report acknowledged.' });
      onChanged?.();
    } catch (err) {
      toast({ tone: 'error', title: formErrors(err).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="p-5" data-testid="driver-reports">
      <h2 className="mb-3 text-base font-semibold">Reported by the driver</h2>
      <ul className="flex flex-col gap-3">
        {reports.map((r) => (
          <li key={r.id} className="rounded-xl border border-line p-3.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{r.kindLabel}</span>
              {r.status === 'REPORTED' ? <Chip tone="action">New</Chip> : <Chip tone="success">Acknowledged</Chip>}
              <span className="ml-auto text-xs text-ink-muted">{at(r.occurredAt ?? r.reportedAt)}</span>
            </div>
            <p className="mt-1.5">{r.description}</p>
            <p className="mt-1 text-xs text-ink-muted">
              {[r.reportedBy && `By ${r.reportedBy}`, r.location && `At ${r.location}`, r.acknowledgedBy && `Seen by ${r.acknowledgedBy}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {r.hasPhoto && <AuthFileLink path={`${fileBase}/driver-reports/${r.id}/file`}>View photo</AuthFileLink>}
              {canAcknowledge && r.status === 'REPORTED' && (
                <Button size="sm" variant="secondary" loading={busy === r.id} onClick={() => acknowledge(r.id)}>
                  Acknowledge
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
