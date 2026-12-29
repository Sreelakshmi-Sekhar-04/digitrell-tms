'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, tokenStore } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { offerKey } from '@/utils/assistant-persist.utils';
import { dateTimeIST } from '@/utils/date.utils';
import type { NotificationFeed, NotificationItem } from '@/types/notification.types';
import { useToast } from '@/components/ui/Toast';
import { FEED_EVENT, takeFreshOffers } from '@/utils/assistant-offer.carrier';
import { emitDataChange, isChatOpen, onChatOpen } from '@/lib/dataSync';

const SEEN_KEY = 'dtms:offer-toasts';
/** How often the feed is read: quickly while someone is looking (quicker with the chat open), rarely in a hidden tab. */
const POLL_CHAT_MS = 2_000;
const POLL_VISIBLE_MS = 4_000;
const POLL_HIDDEN_MS = 30_000;
const pollDelay = (driver: boolean) =>
  document.visibilityState !== 'visible' ? POLL_HIDDEN_MS : driver || isChatOpen() ? POLL_CHAT_MS : POLL_VISIBLE_MS;

/** Shipper header bell: unread badge, latest notifications, click opens the shipment and marks it read. */
export function NotificationBell({ carrier = false, driver = false }: { carrier?: boolean; driver?: boolean }) {
  const router = useRouter();
  const [feed, setFeed] = useState<NotificationFeed>({ unreadCount: 0, notifications: [] });
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** Notification ids this tab has read; null until the first read. */
  const known = useRef<Set<string> | null>(null);

  const toast = useToast();
  const { user } = useAuth();
  const userId = user?.id ?? null;

  // Another user in the same tab starts with an empty bell.
  useEffect(() => {
    setFeed({ unreadCount: 0, notifications: [] });
    known.current = null;
  }, [userId]);

  /** Carrier only: a pop-up for each new load offer, once per notification (remembered across page loads). */
  const alertOffers = useCallback(
    (items: NotificationItem[]) => {
      if (!userId) return;
      const fresh = takeFreshOffers(items, offerKey(SEEN_KEY, userId));
      for (const n of fresh.slice(0, 3))
        toast({
          tone: 'info',
          title: n.title,
          ms: 8000,
          position: 'top-right',
          action: {
            label: 'View',
            onClick: () => {
              api(`/notifications/${n.id}/read`, { method: 'POST' })
                .catch(() => undefined)
                .finally(() => loadRef.current());
              router.push(`/carrier/shipments/${n.tripId}`);
            },
          },
        });
    },
    [toast, router, userId],
  );

  /** The chat reads the same feed (one poll, not two). */
  const share = (f: NotificationFeed) => {
    (window as unknown as { __dtmsFeed?: NotificationFeed }).__dtmsFeed = f;
    window.dispatchEvent(new CustomEvent(FEED_EVENT, { detail: f }));
  };

  // A notification this tab has not seen means the other side (or another user) changed that shipment: say so on the
  // data bus so open pages and the chat read it again. The first poll only learns what already exists.
  const announce = (f: NotificationFeed) => {
    const seen = known.current;
    known.current = new Set(f.notifications.map((n) => n.id));
    if (!seen) return;
    const ids = new Set<string>();
    for (const n of f.notifications) if (!seen.has(n.id) && n.tripId) ids.add(n.tripId);
    ids.forEach((id) => emitDataChange({ kind: 'trip', id, source: 'remote', via: 'poll' }));
  };

  const loadRef = useRef<() => void>(() => undefined);
  const load = useCallback(async () => {
    const token = tokenStore.get();
    if (!token) return;
    try {
      const f = await api<NotificationFeed>('/notifications');
      if (tokenStore.get() !== token) return; // signed out or another user meanwhile: drop this answer
      setFeed((cur) => (JSON.stringify(cur) === JSON.stringify(f) ? cur : f));
      share(f);
      announce(f);
      if (carrier) alertOffers(f.notifications);
    } catch {
      /* the bell is a convenience; stay quiet */
    }
  }, [carrier, alertOffers]);
  loadRef.current = load;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let running = false;
    // One read at a time; the next one is timed from the end of the last, so a slow server is never piled up on.
    const run = async () => {
      if (running || stopped) return;
      running = true;
      if (timer) clearTimeout(timer);
      await load();
      running = false;
      if (!stopped) timer = setTimeout(run, pollDelay(driver));
    };
    void run();
    // Coming back to the tab, or opening the chat, reads at once.
    const now = () => {
      if (document.visibilityState === 'visible') void run();
    };
    document.addEventListener('visibilitychange', now);
    window.addEventListener('focus', now);
    const offChat = onChatOpen(now);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', now);
      window.removeEventListener('focus', now);
      offChat();
    };
  }, [load, driver]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openItem = async (n: NotificationItem) => {
    setOpen(false);
    if (!n.read) {
      try {
        await api(`/notifications/${n.id}/read`, { method: 'POST' });
      } catch {
        /* ignore */
      }
    }
    load();
    if (n.tripId) router.push(driver ? `/driver/trips/${n.tripId}` : carrier ? `/carrier/shipments/${n.tripId}` : `/shipments/${n.tripId}`);
  };
  /**
   * Opening the bell counts as seeing it: everything unread is marked read and the badge clears. The list only
   * shows the latest 30, so older unread items are cleared too rather than keeping a badge nobody can act on.
   * The items that were new keep their highlight until the list closes.
   */
  const openList = async () => {
    const token = tokenStore.get();
    if (!token) return;
    let shown: NotificationFeed;
    try {
      shown = await api<NotificationFeed>('/notifications');
    } catch {
      return;
    }
    if (tokenStore.get() !== token) return; // another user meanwhile: neither show this list nor mark theirs read
    setFeed(shown);
    share(shown); // before they are marked read, or the chat would never tell the ones that just arrived
    if (!shown.unreadCount) return;
    try {
      await api('/notifications/read-all', { method: 'POST' });
      setFeed((f) => ({ ...f, unreadCount: 0 }));
    } catch {
      /* the badge catches up on the next poll */
    }
  };
  const readAll = async () => {
    try {
      await api('/notifications/read-all', { method: 'POST' });
    } catch {
      /* ignore */
    }
    load();
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          if (!open) openList();
        }}
        aria-label={feed.unreadCount ? `Notifications, ${feed.unreadCount} unread` : 'Notifications'}
        aria-haspopup="true"
        aria-expanded={open}
        data-testid="notif-bell"
        className="relative flex h-9 w-9 items-center justify-center rounded-lg text-brand-dark hover:bg-brand-tint"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {feed.unreadCount > 0 && (
          <span
            data-testid="notif-badge"
            className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-tone-danger px-1 text-center text-[11px] font-bold leading-[18px] text-white"
          >
            {feed.unreadCount > 99 ? '99+' : feed.unreadCount}
          </span>
        )}
      </button>
      {open && (
        <div
          role="menu"
          data-testid="notif-list"
          className="absolute right-0 z-50 mt-2 w-[min(92vw,360px)] rounded-xl border border-line bg-white shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            <button
              type="button"
              onClick={readAll}
              disabled={!feed.unreadCount}
              className="text-[13px] font-semibold text-brand-dark disabled:opacity-40"
            >
              Mark all read
            </button>
          </div>
          {feed.notifications.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-ink-muted">Nothing yet.</p>
          ) : (
            <ul className="max-h-[420px] overflow-y-auto">
              {feed.notifications.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => openItem(n)}
                    className={`block w-full border-b border-line-faint px-4 py-3 text-left hover:bg-brand-tint ${n.read ? '' : 'bg-[#F0F8F8]'}`}
                  >
                    <span className={`block text-sm ${n.read ? '' : 'font-semibold'}`}>{n.title}</span>
                    <span className="mt-0.5 block text-xs text-ink-muted">{dateTimeIST(n.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
