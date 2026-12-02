import { Chip } from '@/components/ui/Chip';
import type { TeamUser } from '@/types/master.types';

export function UserStatusChip({ u }: { u: TeamUser }) {
  if (u.status === 'INACTIVE') return <Chip tone="neutral">Deactivated</Chip>;
  if (u.status === 'INVITED') return <Chip tone="action">Invited</Chip>;
  return <Chip tone="success">Active</Chip>;
}
