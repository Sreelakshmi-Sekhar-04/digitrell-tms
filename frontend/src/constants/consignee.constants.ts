import type { Tone } from '@/components/ui/Chip';
import type { ReceiptOutcome } from '@/types/consignee.types';

/** Tone for the receiver-worded status label. */
export const CONSIGNEE_STATUS_TONE: Record<string, Tone> = {
  'Being planned': 'neutral',
  'Carrier confirmed': 'neutral',
  'Truck assigned': 'action',
  'Ready for pickup': 'action',
  'In transit': 'progress',
  'Delayed on the road': 'danger',
  Delivered: 'success',
  Cancelled: 'danger',
};

export const RECEIPT_CHOICES: { id: ReceiptOutcome; label: string; help: string }[] = [
  { id: 'ACCEPTED', label: 'Received in full', help: 'Everything arrived and is in good condition.' },
  { id: 'PARTIAL', label: 'Received partly (short)', help: 'Some units did not arrive. Nothing was damaged or wrong.' },
  { id: 'ACCEPTED_WITH_DISCREPANCY', label: 'Received with damage or wrong goods', help: 'Some units were damaged, or different goods arrived.' },
  { id: 'REJECTED', label: 'Reject delivery', help: 'You are not accepting this delivery.' },
];

export const HOME_TILES = [
  { key: 'today', label: 'Arriving today', href: '/consignee/incoming' },
  { key: 'inTransit', label: 'In transit', href: '/consignee/incoming' },
  { key: 'pendingConfirmation', label: 'Awaiting your confirmation', href: '/consignee/incoming' },
  { key: 'attention', label: 'Needs attention', href: '/consignee/incoming' },
  { key: 'expected', label: 'Expected', href: '/consignee/incoming' },
  { key: 'delivered', label: 'Delivered', href: '/consignee/history' },
] as const;
