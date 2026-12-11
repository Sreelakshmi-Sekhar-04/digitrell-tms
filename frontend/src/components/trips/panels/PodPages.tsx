'use client';

import { dateTimeIST } from '@/utils/date.utils';
import { openShipperFile } from '@/utils/document.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import type { TripPod } from '@/types/trip.types';

const STATUS: Record<TripPod['status'], { label: string; tone: 'action' | 'success' | 'danger' }> = {
  PENDING_VERIFICATION: { label: 'Waiting for verification', tone: 'action' },
  APPROVED: { label: 'Approved', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};

/** The pages of one POD as buttons that open each file (fetched with the session, shown in a new tab). */
export function PodPages({ pod }: { pod: TripPod }) {
  if (!pod.pages.length) return <p className="text-sm text-ink-muted">No pages were attached.</p>;
  return (
    <ul aria-label="POD pages" className="flex flex-wrap gap-2">
      {pod.pages.map((p, i) => (
        <li key={p.fileId}>
          <Button size="sm" variant="secondary" onClick={() => openShipperFile(p.url)} aria-label={`Open page ${i + 1}: ${p.name}`}>
            Page {i + 1} · {p.name.length > 24 ? `${p.name.slice(0, 21)}...` : p.name}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** Earlier PODs of the shipment (rejected ones with the reason), newest first. */
export function PodHistory({ pods }: { pods: TripPod[] }) {
  if (!pods.length) return null;
  return (
    <section aria-label="Earlier PODs" className="mt-4 border-t border-line-faint pt-3">
      <h3 className="mb-2 text-sm font-semibold">Earlier PODs</h3>
      <ul className="flex flex-col gap-2 text-sm">
        {pods.map((p) => (
          <li key={p.id} className="rounded-xl border border-line-faint px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Chip>
              <span className="text-xs text-ink-muted">
                Uploaded {dateTimeIST(p.uploadedAt)}
                {p.uploadedBy ? ` by ${p.uploadedBy}` : ''}
                {p.verifiedAt ? ` · ${p.status === 'REJECTED' ? 'rejected' : 'approved'} ${dateTimeIST(p.verifiedAt)}${p.verifiedBy ? ` by ${p.verifiedBy}` : ''}` : ''}
              </span>
            </div>
            {p.rejectReason && <p className="mt-1">Reason: {p.rejectReason}</p>}
            {p.remarks && <p className="mt-1 text-ink-muted">Carrier note: {p.remarks}</p>}
            <div className="mt-2">
              <PodPages pod={p} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
