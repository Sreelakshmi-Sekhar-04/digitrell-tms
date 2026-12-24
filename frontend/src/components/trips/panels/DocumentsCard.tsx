import { dateShort } from '@/utils/date.utils';
import { openShipperPodPhoto } from '@/utils/document.utils';
import { tripLr } from '@/utils/trip.utils';
import { STORED_POD_PHOTO } from '@/constants/trip.constants';
import { Chip } from '@/components/ui/Chip';
import { Card } from '@/components/ui/Card';
import { EwayBillList } from '@/components/trips/panels/EwayBillList';
import type { TripDetail } from '@/types/trip.types';

type Doc = TripDetail['documents'][number];

export function DocumentsCard({ trip }: { trip: TripDetail }) {
  const row = (label: string, doc: Doc | undefined, pending: string) => (
    <div key={label} className="flex items-center justify-between gap-2 border-b border-line-faint py-2 last:border-0">
      <span>
        {label}
        {doc?.number ? ` ${doc.number}` : ''}
        {doc?.kind === 'POD' && doc.fileUrl === STORED_POD_PHOTO && (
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
      {doc ? (
        <Chip tone="success">
          {doc.validUntil
            ? `Valid to ${dateShort(doc.validUntil)}`
            : label === 'POD photo'
              ? trip.pod.accepted
                ? 'Accepted'
                : 'Received'
              : 'Issued'}
        </Chip>
      ) : (
        <Chip tone="neutral">{pending}</Chip>
      )}
    </div>
  );
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-semibold">Documents</h2>
      <div className="flex flex-col text-sm">
        {row('LR', tripLr(trip), 'After truck is confirmed')}
        <EwayBillList tripId={trip.id} pending="After truck is confirmed" />
        {row('POD photo', trip.documents.find((d) => d.kind === 'POD'), 'After delivery')}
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
