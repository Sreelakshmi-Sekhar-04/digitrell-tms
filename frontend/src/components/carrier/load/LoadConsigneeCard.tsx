import { Card } from '@/components/ui/Card';
import { prettyPhone } from '@/utils/format.utils';
import type { ConsigneeRef } from '@/types/consignee.types';

/** Who receives the load at the drop (from the shipper's Consignee master). */
export function LoadConsigneeCard({ consignee: c }: { consignee: ConsigneeRef | null | undefined }) {
  if (!c) return null;
  return (
    <Card className="p-5" data-testid="load-consignee">
      <h2 className="mb-3 text-base font-semibold">Consignee</h2>
      <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="text-ink-muted">Name</dt>
        <dd>{c.name}</dd>
        {(c.contactName || c.mobile) && (
          <>
            <dt className="text-ink-muted">Contact</dt>
            <dd>{[c.contactName, c.mobile && prettyPhone(c.mobile)].filter(Boolean).join(' · ')}</dd>
          </>
        )}
        {c.address && (
          <>
            <dt className="text-ink-muted">Address</dt>
            <dd>{c.address}</dd>
          </>
        )}
      </dl>
    </Card>
  );
}
