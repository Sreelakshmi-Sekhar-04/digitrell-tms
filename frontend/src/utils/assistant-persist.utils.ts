/**
 * The open chat survives a page refresh: a snapshot in sessionStorage (this tab only), one per user and workspace.
 * Pure helpers; useAssistantPersist decides when to save and restore. Never holds the token or file contents.
 */
import type { ChatMessage } from '@/types/assistant.types';

export const SNAPSHOT_PREFIX = 'assistant.chat.';
export const SNAPSHOT_VERSION = 1;
/** The latest messages kept, and the size past which the snapshot is cut down further. */
export const MAX_MESSAGES = 100;
const MAX_CHARS = 450_000;

export interface Snapshot {
  v: number;
  conversationId: string | null;
  open: boolean;
  draft: string;
  messages: ChatMessage[];
  /** Assistant messages that arrived while the panel was closed (the number on the chat button). */
  unread?: number;
  /** The open conversation of the chat (useAssistantTalk's state), as plain data. */
  talk: unknown;
}

export const snapshotKey = (userId: string, carrier: boolean) => `${SNAPSHOT_PREFIX}v${SNAPSHOT_VERSION}.${carrier ? 'carrier' : 'shipper'}.${userId}`;

/** Messages as stored: the latest ones, without the files' details. */
const slim = (messages: ChatMessage[], n: number): ChatMessage[] => messages.slice(-n).map(({ attachments: _a, ...m }) => (void _a, m as ChatMessage));

export function writeSnapshot(key: string, s: Snapshot): void {
  try {
    let text = JSON.stringify({ ...s, messages: slim(s.messages, MAX_MESSAGES) });
    if (text.length > MAX_CHARS) text = JSON.stringify({ ...s, messages: slim(s.messages, 30) });
    if (text.length > MAX_CHARS) return;
    window.sessionStorage.setItem(key, text);
  } catch {
    /* storage blocked or full: the chat just does not survive a refresh */
  }
}

export function readSnapshot(key: string): Snapshot | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const s = JSON.parse(raw) as Snapshot;
    if (!s || s.v !== SNAPSHOT_VERSION || !Array.isArray(s.messages)) throw new Error('old');
    return s;
  } catch {
    removeSnapshot(key);
    return null;
  }
}

export function removeSnapshot(key: string): void {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    /* blocked */
  }
}

/** Login, logout and an expired session: nobody sees another user's chat in the same tab. */
export function clearAssistantSnapshots(): void {
  try {
    const gone: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const k = window.sessionStorage.key(i);
      if (k?.startsWith(SNAPSHOT_PREFIX)) gone.push(k);
    }
    gone.forEach((k) => window.sessionStorage.removeItem(k));
  } catch {
    /* blocked */
  }
}

/** localStorage keys that remember which load offers were already said (toast, chat): one per user. */
export const OFFER_SEEN_KEYS = ['dtms:offer-toasts', 'dtms:offer-chat'];
export const offerKey = (base: string, userId: string) => `${base}:${userId}`;

/** The bell's shared feed lives on window; drop it so another user in the same tab never reads it. */
export function clearSharedFeed(): void {
  try {
    delete (window as unknown as { __dtmsFeed?: unknown }).__dtmsFeed;
  } catch {
    /* ignore */
  }
}

/** Sign-out: the feed and every remembered-offer list (old unkeyed names included) are removed. */
export function clearOfferStorage(): void {
  clearSharedFeed();
  try {
    const gone: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && OFFER_SEEN_KEYS.some((b) => k === b || k.startsWith(b + ':'))) gone.push(k);
    }
    gone.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    /* blocked */
  }
}
