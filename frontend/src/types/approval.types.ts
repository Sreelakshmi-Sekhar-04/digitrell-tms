/** A pending approval in the Approvals list. */
export interface ApprovalItem {
  id: string;
  kind: string;
  kindLabel: string;
  tripId: string;
  ref: string;
  summary: string;
  reason: string;
  amount: number;
  quoted?: number;
  asked?: number;
  createdAt: string;
}
