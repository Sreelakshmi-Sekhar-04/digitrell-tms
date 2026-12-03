import { dateShort } from '@/utils/date.utils';
import { openShipperPodPhoto } from '@/utils/document.utils';
import { tripEwb, tripLr } from '@/utils/trip.utils';
import { STORED_POD_PHOTO } from '@/constants/trip.constants';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import type { TripDetail } from '@/types/trip.types';

export function DocumentsCard({ trip }: { trip: TripDetail }) {
  const rows: { label: string; doc?: TripDetail['documents'][number]; pending: string }[] = [
    { label: 'LR', doc: tripLr(trip), pending: 'After truck is confirmed' },
    { label: 'E-way bill', doc: tripEwb(trip), pending: 'After truck is confirmed' },
    { label: 'POD photo', doc: trip.documents.find((d) => d.kind === 'POD'), pending: 'After delivery' },
  ];
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-semibold">Documents</h2>
      <div className="flex flex-col text-sm">
        {rows.map((r) => (
          <div
            key={r.label}
            className="flex items-center justify-between gap-2 border-b border-line-faint py-2 last:border-0"
          >
            <span>
              {r.label}
              {r.doc?.number ? ` ${r.doc.number}` : ''}
              {r.doc?.kind === 'POD' && r.doc.fileUrl === STORED_POD_PHOTO && (
                <>
                  {' '}
                  ·{' '}
                  <button
                    type="button"
                    onClick={() => openShipperPodPhoto(trip.id)}
                    className="font-semibold text-brand-dark underline"
                  >
                    View POD photo
                  </button>
                </>
              )}
            </span>
            {r.doc ? (
              <Chip tone="success">
                {r.doc.validUntil
                  ? `Valid to ${dateShort(r.doc.validUntil)}`
                  : r.label === 'POD photo'
                    ? trip.pod.accepted
                      ? 'Accepted'
                      : 'Received'
                    : 'Issued'}
              </Chip>
            ) : (
              <Chip tone="neutral">{r.pending}</Chip>
            )}
          </div>
        ))}
        {trip.pod.rule !== 'DIGITAL' && trip.pod.accepted && (
          <div className="flex items-center justify-between gap-2 py-2">
            <span>POD hard copy</span>
            <Chip tone={trip.pod.hardCopy ? 'success' : 'action'}>{trip.pod.hardCopy ? 'Received' : 'Waiting'}</Chip>
          </div>
        )}
      </div>
    </Card>
  );
}
