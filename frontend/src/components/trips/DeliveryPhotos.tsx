'use client';

import { PHOTO_KIND_LABEL } from '@/constants/delivery.constants';
import { dateTimeIST } from '@/utils/date.utils';
import { openDeliveryPhoto } from '@/utils/document.utils';
import type { DeliveryPhoto } from '@/types/carrier.types';

/** The photos taken at the drop, as links that open each one (both sides; the API checks the company). */
export function DeliveryPhotos({
  side,
  tripId,
  photos,
  kinds,
}: {
  side: 'carrier' | 'shipper';
  tripId: string;
  photos: DeliveryPhoto[] | undefined;
  kinds?: DeliveryPhoto['kind'][];
}) {
  // Absent when the API predates delivery photos (e.g. backend not restarted yet): show nothing.
  const all = photos ?? [];
  const list = kinds ? all.filter((p) => kinds.includes(p.kind)) : all;
  if (!list.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2 text-xs">
      {list.map((p, i) => (
        <li key={p.id}>
          <button
            type="button"
            className="rounded-btn border border-line-faint px-2 py-1 font-semibold text-brand-dark hover:bg-brand-tint"
            onClick={() => openDeliveryPhoto(side, tripId, p.id)}
            title={`${p.fileName}, ${dateTimeIST(p.at)}`}
          >
            {PHOTO_KIND_LABEL[p.kind] ?? 'Photo'} photo {i + 1}
          </button>
        </li>
      ))}
    </ul>
  );
}
