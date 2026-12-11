'use client';

import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useApi } from '@/hooks/useApi';
import { ago } from '@/utils/date.utils';
import type { NotificationFeed, NotificationItem } from '@/types/notification.types';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { ErrorPanel } from './PortalBits';

/** Notifications page of a portal: newest first; opening one marks it read and goes to its trip or shipment. */
export function PortalNotifications({ base }: { base: '/driver/trips' | '/consignee/shipments' }) {
  const router = useRouter();
  const { data, error, reload } = useApi<NotificationFeed>('/notifications');
  const changed = () => {
    reload();
    window.dispatchEvent(new Event('dtms:notifications-changed'));
  };
  const open = async (n: NotificationItem) => {
    if (!n.read) await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
    changed();
    if (n.tripId) router.push(`${base}/${n.tripId}`);
  };
  const readAll = async () => {
    await api('/notifications/read-all', { method: 'POST' }).catch(() => undefined);
    changed();
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold">Notifications</h1>
        {!!data?.unreadCount && (
          <Button variant="secondary" size="sm" onClick={readAll}>
            Mark all read
          </Button>
        )}
      </div>
      {error ? (
        <ErrorPanel message={error} onRetry={reload} />
      ) : !data ? (
        <Card className="p-5">
          <Skeleton lines={4} />
        </Card>
      ) : !data.notifications.length ? (
        <Card>
          <EmptyState title="No notifications yet">
            New assignments and updates on your shipments show up here.
          </EmptyState>
        </Card>
      ) : (
        <Card className="divide-y divide-line">
          {data.notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => open(n)}
              className="flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-brand-soft"
            >
              <span
                aria-hidden="true"
                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-transparent' : 'bg-attention'}`}
              />
              <span className="min-w-0 flex-1">
                <span className={`block text-[15px] ${n.read ? 'text-ink-soft' : 'font-semibold'}`}>{n.title}</span>
                {n.body && <span className="mt-0.5 block text-sm text-ink-muted">{n.body}</span>}
                <span className="mt-1 block text-xs text-ink-muted">
                  {ago(n.createdAt)}
                  {!n.read && <span className="sr-only"> (unread)</span>}
                </span>
              </span>
            </button>
          ))}
        </Card>
      )}
    </div>
  );
}
