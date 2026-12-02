import { Chip } from '@/components/ui/Chip';
import { prettyDate } from '@/utils/format.utils';
import type { RateCard } from '@/types/master.types';

/** Chip showing whether a rate card is current, ending soon, not started or expired. */
export function RateCardValidity({ c }: { c: RateCard }) {
  if (c.validity === 'EXPIRED') return <Chip tone="danger">Expired {c.validTo && prettyDate(c.validTo)}</Chip>;
  if (c.validity === 'NOT_STARTED') return <Chip tone="neutral">From {c.validFrom && prettyDate(c.validFrom)}</Chip>;
  if (c.expiringSoon && c.daysToExpiry != null)
    return (
      <Chip tone="action">
        Ends in {c.daysToExpiry} day{c.daysToExpiry === 1 ? '' : 's'} · {c.validTo && prettyDate(c.validTo)}
      </Chip>
    );
  return <Chip tone="success">{c.validTo ? `Valid till ${prettyDate(c.validTo)}` : 'Current'}</Chip>;
}
