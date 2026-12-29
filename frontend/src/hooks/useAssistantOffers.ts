'use client';

import { useEffect, useRef } from 'react';
import { useAuth } from '@/lib/auth';
import { api } from '@/lib/api';
import { localId, type useAssistantChat } from '@/hooks/useAssistantChat';
import { offerKey } from '@/utils/assistant-persist.utils';
import { FEED_EVENT } from '@/utils/assistant-offer.carrier';
import { GROUP_OVER, MAX_PER_POLL, SEEN_KEY, groupMessage, notifyItem, singleMessage, takeFresh, type NotifyItem } from '@/utils/assistant-notify';
import type { ChatMessage } from '@/types/assistant.types';
import type { NotificationFeed, NotificationItem } from '@/types/notification.types';

type Chat = ReturnType<typeof useAssistantChat>;

/**
 * Every in-app notification of the signed-in user arrives in the chat: one message (with a decision button where the
 * user must act), or one grouped message when more than 2 come in one poll. It listens to the bell's feed (one poll),
 * says each notification once per user (also across a refresh), and waits while the user is typing, a message is
 * loading or a card waits for Confirm (`quiet` decides).
 */
export function useAssistantOffers(chat: Chat, quiet: () => boolean, enabled: boolean, greet: () => ChatMessage) {
  const { user } = useAuth();
  const queue = useRef<NotificationItem[][]>([]);
  const queueOf = useRef<string | null>(null);
  const working = useRef(false);
  const latest = useRef({ chat, quiet, user, greet });
  latest.current = { chat, quiet, user, greet };

  const drain = useRef(() => {});
  drain.current = async () => {
    if (working.current) return;
    working.current = true;
    try {
      while (queue.current.length && latest.current.quiet()) {
        const batch = queue.current[0];
        const made = await Promise.all(
          batch.map(async (n): Promise<NotifyItem | null> => {
            try {
              return await notifyItem(n, latest.current.user);
            } catch {
              const carrier = latest.current.user?.companyType === 'CARRIER';
              const line = n.title.length > 60 ? `${n.title.slice(0, 59)}…` : n.title;
              return { ref: n.title.slice(0, 20), content: line, line, rank: 2, at: +new Date(n.createdAt), chips: [], view: { label: 'View', intent: { kind: carrier ? 'cShipments' : 'shipments' } } };
            }
          }),
        );
        // Each item keeps the shipment of the notification it came from, for the By shipment view.
        const tripOf = new Map<NotifyItem, string | null>();
        made.forEach((x, i) => x && tripOf.set(x, batch[i]?.tripId ?? null));
        // An offer answered while it was being fetched (accepted from a card, say) is no longer an offer: drop its Accept.
        const items = (
          await Promise.all(
            made.map(async (x) => {
              const acc = x?.chips.find((c) => c.label === 'Accept' && c.intent.kind === 'nAccept');
              if (!x || !acc || acc.intent.kind !== 'nAccept') return x;
              const open = await api<{ load: { panel?: string } }>(`/carrier/loads/${encodeURIComponent(acc.intent.id)}`).then((r) => r.load.panel === 'offer', () => true);
              return open ? x : null;
            }),
          )
        ).filter((x): x is NotifyItem => !!x);
        if (items.length && !latest.current.quiet()) break; // the user started something meanwhile: try again later
        queue.current.shift();
        if (!items.length) continue;
        const { chat: c, greet: g } = latest.current;
        const grouped = items.length > GROUP_OVER;
        const gid = localId('g');
        const parts = grouped
          ? [{ id: gid, tripId: null as string | null, ...groupMessage(items, gid) }]
          : items.map((it) => ({ id: localId('g'), tripId: tripOf.get(it) ?? null, ...singleMessage(it) }));
        const msgs: ChatMessage[] = parts.map((x) => ({
          tripId: x.tripId,
          id: x.id, role: 'assistant', content: x.content, status: 'done', trips: [], at: new Date().toISOString(), guide: x.guide, keepLive: grouped ? ('group' as const) : true,
        }));
        // A fresh chat keeps its greeting and menu as the last message (so Book a shipment and the rest stay at hand);
        // updates that arrive into a chat already in use come after what is there.
        c.appendLocal(c.messages.length === 0 ? [...msgs, g()] : msgs, { background: true });
      }
    } finally {
      working.current = false;
    }
  };

  const userId = user?.id ?? null;
  useEffect(() => {
    if (!enabled || !userId) return;
    // Emptied only for another user: items here are already remembered as told, so clearing them for the same user
    // (this effect can run twice) would lose them.
    if (queueOf.current !== userId) queue.current = [];
    queueOf.current = userId;
    const seenKey = offerKey(SEEN_KEY, userId);
    const take = (feed: NotificationFeed) => {
      const fresh = takeFresh(feed.notifications, seenKey).slice(0, MAX_PER_POLL).reverse(); // oldest first
      if (fresh.length) queue.current.push(fresh);
      void drain.current();
    };
    const onFeed = (e: Event) => take((e as CustomEvent<NotificationFeed>).detail);
    window.addEventListener(FEED_EVENT, onFeed);
    const cached = (window as unknown as { __dtmsFeed?: NotificationFeed }).__dtmsFeed;
    if (cached) take(cached);
    const t = setInterval(() => queue.current.length && void drain.current(), 500);
    return () => {
      window.removeEventListener(FEED_EVENT, onFeed);
      clearInterval(t);
    };
  }, [enabled, userId]);
}
