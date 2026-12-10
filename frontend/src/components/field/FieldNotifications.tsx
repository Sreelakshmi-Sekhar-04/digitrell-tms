'use client';

import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { dateTimeIST } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import type { NotificationFeed, NotificationItem } from '@/types/notification.types';

/** Notifications tab of a field app; a notice about a trip opens it (`hrefFor`). */
export function FieldNotifications({ hrefFor }: { hrefFor: (tripId: string) => string }) {
  const router = useRouter();
  const feed = useApi<NotificationFeed>('/notifications');
  const open = async (n: NotificationItem) => {
    if (!n.read) await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
    if (n.tripId) router.push(hrefFor(n.tripId));
    else feed.reload();
  };
  const readAll = async () => {
    await api('/notifications/read-all', { method: 'POST' }).catch(() => undefined);
    feed.reload();
  };
  const items = feed.data?.notifications ?? [];
  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Notifications</h1>
        {(feed.data?.unreadCount ?? 0) > 0 && (
          <Button size="sm" variant="ghost" onClick={readAll}>
            Mark all read
          </Button>
        )}
      </div>
      <Card>
        {feed.loading && !feed.data ? (
          <div className="p-4">
            <Skeleton />
          </div>
        ) : items.length === 0 ? (
          <EmptyState title="No notifications yet">New trips, changes and updates appear here.</EmptyState>
        ) : (
          <ul aria-label="Notifications" className="divide-y divide-line">
            {items.map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => open(n)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-brand-soft">
                  <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : 'bg-attention'}`} />
                  <span className="min-w-0">
                    <span className={`block text-sm ${n.read ? '' : 'font-semibold'}`}>{n.title}</span>
                    {n.body && <span className="block text-xs text-ink-muted">{n.body}</span>}
                    <span className="block text-xs text-ink-muted">{dateTimeIST(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
