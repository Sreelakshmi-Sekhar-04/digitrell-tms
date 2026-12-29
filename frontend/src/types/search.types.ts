import type { IconName } from '@/components/ui/Icon';
import type { Tone } from '@/components/ui/Chip';

export interface SearchPage {
  href: string;
  label: string;
  icon: IconName;
}

export interface SearchShipment {
  href: string;
  number: string;
  lane: string;
  status: string;
  tone: Tone;
}
