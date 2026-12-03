export interface ApprovalItem {
  id: string;
  kind: 'AWARD' | 'PAYMENT' | 'EXCEPTION' | 'CLAIM';
  kindLabel: string;
  tripId: string;
  ref: string;
  summary: string;
  reason: string;
  amount: number;
  quoted?: number;
  asked?: number;
  createdAt: Date;
}
