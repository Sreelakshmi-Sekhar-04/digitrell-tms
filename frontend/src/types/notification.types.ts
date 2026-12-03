/** A notification in the header bell. */
export interface NotificationItem {
  id: string;
  kind: string;
  tripId: string | null;
  title: string;
  body: string | null;
  read: boolean;
  createdAt: string;
}
export interface NotificationFeed {
  unreadCount: number;
  notifications: NotificationItem[];
}
