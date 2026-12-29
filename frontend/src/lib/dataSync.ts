/**
 * One small client bus that says "some data changed", so every open page and the chat assistant stay in step.
 * A change is emitted automatically by every successful POST/PUT/PATCH/DELETE in lib/api.ts, by the notification poll
 * (what the other side did) and mirrored to the user's other tabs through BroadcastChannel.
 * Listeners only ever re-READ data: reading never emits, so there are no loops.
 */
export type DataKind = 'trip' | 'load' | 'fleet' | 'leave' | 'invoice' | 'approval' | 'any';
/** chat: a step taken in the chat; page: a screen of the app; remote: someone else (the other side, polled). */
export type DataSource = 'chat' | 'page' | 'remote';
export interface DataChange {
  kind: DataKind;
  /** The shipment (trip/load) id when the path or notification names one. */
  id?: string;
  source: DataSource;
  /** tab: mirrored from another tab of this browser; poll: seen by the notification poll. */
  via?: 'tab' | 'poll';
}

const EVENT = 'dtms:data-change';
const CHANNEL = 'dtms-data-sync';
let channel: BroadcastChannel | null = null;
const tabId = Math.random().toString(36).slice(2);

const signedIn = () => {
  try {
    return !!window.localStorage.getItem('dtms.token');
  } catch {
    return false;
  }
};

/** Sign-out: closes the cross-tab channel so another tab of this browser learns nothing more (it reopens on the next sign-in). */
export function closeDataSync(): void {
  channel?.close();
  channel = null;
}

function chan(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (e: MessageEvent<{ from: string; change: DataChange }>) => {
      if (!e.data || e.data.from === tabId || !signedIn()) return; // nothing is taken in while signed out
      dispatch({ ...e.data.change, via: 'tab' });
    };
  }
  return channel;
}

function dispatch(c: DataChange) {
  window.dispatchEvent(new CustomEvent<DataChange>(EVENT, { detail: c }));
}

export function emitDataChange(c: DataChange): void {
  if (typeof window === 'undefined') return;
  dispatch(c);
  if (c.via !== 'tab' && signedIn()) {
    try {
      chan()?.postMessage({ from: tabId, change: { kind: c.kind, id: c.id, source: c.source } });
    } catch {
      /* a closed channel: the other tabs catch up on focus */
    }
  }
}

/** Runs cb for each change (this tab's and other tabs'). Returns the unsubscribe function. */
export function onDataChange(cb: (c: DataChange) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  chan();
  const h = (e: Event) => cb((e as CustomEvent<DataChange>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

// Requests started inside runAsChat are the chat's own steps (their replies already say what happened).
let chatDepth = 0;
export async function runAsChat<T>(fn: () => Promise<T>): Promise<T> {
  chatDepth += 1;
  try {
    return await fn();
  } finally {
    chatDepth -= 1;
  }
}
export const currentSource = (): DataSource => (chatDepth > 0 ? 'chat' : 'page');

/** What a successful write changed, from its path: /carrier/loads/ID/accept -> load ID. Reads of the app's own bookkeeping say nothing. */
export function changeFromPath(path: string, source: DataSource): DataChange | null {
  const p = path.split('?')[0]!;
  if (/^\/(notifications|auth|assistant\/(guide|conversations|attachments|voice))/.test(p)) return null;
  const m = /^\/(?:carrier\/loads|carrier\/shipments|trips|loads)\/([^/]+)/.exec(p);
  if (m) return { kind: p.startsWith('/carrier') ? 'load' : 'trip', id: decodeURIComponent(m[1]!), source };
  if (/^\/carrier\/(fleet|trucks|drivers)|^\/driver\/leave|^\/(trucks|drivers)/.test(p)) return { kind: p.includes('leave') ? 'leave' : 'fleet', source };
  if (/invoice/.test(p)) return { kind: 'invoice', source };
  if (/^\/approvals|approval/.test(p)) return { kind: 'approval', source };
  return { kind: 'any', source };
}

// Whether the chat panel is open: the notification poll runs faster while it is (see NotificationBell).
let chatOpen = false;
const OPEN_EVENT = 'dtms:chat-open';
export const isChatOpen = () => chatOpen;
export function setChatOpen(v: boolean) {
  if (chatOpen === v || typeof window === 'undefined') return;
  chatOpen = v;
  window.dispatchEvent(new Event(OPEN_EVENT));
}
export function onChatOpen(cb: () => void): () => void {
  window.addEventListener(OPEN_EVENT, cb);
  return () => window.removeEventListener(OPEN_EVENT, cb);
}
