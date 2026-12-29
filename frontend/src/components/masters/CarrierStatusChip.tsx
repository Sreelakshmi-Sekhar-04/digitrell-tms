import { Chip } from '@/components/ui/Chip';
import type { Carrier } from '@/types/master.types';

export function CarrierStatusChip({ c }: { c: Carrier }) {
  if (!c.isActive) return <Chip tone="neutral">Not in use</Chip>;
  if (c.status === 'INVITED')
    return <Chip tone="action">{c.joinState === 'AWAITING_APPROVAL' ? 'Waiting for approval' : 'Invited'}</Chip>;
  return <Chip tone="success">Active</Chip>;
}
