import { Chip } from '@/components/ui/Chip';
import type { Lane } from '@/types/master.types';

export function LaneStatusChip({ l }: { l: Lane }) {
  if (!l.isActive) return <Chip tone="neutral">Inactive</Chip>;
  if (!l.carriers.length) return <Chip tone="action">Needs carriers</Chip>;
  return <Chip tone="success">Active</Chip>;
}
