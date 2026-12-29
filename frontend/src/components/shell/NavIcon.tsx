import { Icon, type IconName } from '@/components/ui/Icon';
import type { NavIconKey } from '@/types/nav.types';

const NAMES: Record<NavIconKey, IconName> = {
  home: 'home',
  shipments: 'truck',
  approvals: 'check-circle',
  masters: 'database',
  fleet: 'fleet',
  reports: 'chart',
  insights: 'sparkles',
  policies: 'shield',
};

/** Icon for a menu item; decorative (the label carries the meaning). */
export function NavIcon({ name, size = 18, active = false }: { name?: NavIconKey; size?: number; active?: boolean }) {
  return name ? <Icon name={NAMES[name]} size={size} active={active} /> : null;
}
