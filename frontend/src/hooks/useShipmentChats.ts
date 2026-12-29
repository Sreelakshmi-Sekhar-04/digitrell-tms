'use client';

import { useCallback, useRef, useState } from 'react';
import { withDraft } from '@/utils/assistant-chats.utils';
import { GENERAL_KEY } from '@/utils/assistant-groups.utils';

/** Which shipment chat is open, and each chat's own unsent text and scroll position. */
export function useShipmentChats() {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** Scroll position by chat key; absent = show the newest message. */
  const scrolls = useRef<Map<string, number>>(new Map());
  /** The chat just left, so the list can put focus back on its row. */
  const [leftKey, setLeftKey] = useState<string | null>(null);

  const openChat = useCallback((key: string) => {
    setLeftKey(null);
    setOpenKey(key);
  }, []);
  const back = useCallback(() => {
    setOpenKey((key) => {
      setLeftKey(key);
      return null;
    });
  }, []);
  const setDraft = useCallback((key: string, text: string) => setDrafts((d) => withDraft(d, key, text)), []);
  /** New chat, another past chat or another user: nothing of the old one is kept. */
  const reset = useCallback(() => {
    setOpenKey(null);
    setLeftKey(null);
    setDrafts({});
    scrolls.current.clear();
  }, []);
  /** New chat: General forgets its text and place; the shipment chats keep theirs. An open chat gives way to General. */
  const freshGeneral = useCallback(() => {
    scrolls.current.delete(GENERAL_KEY);
    setDrafts((d) => withDraft(d, GENERAL_KEY, ''));
    setLeftKey(null);
    setOpenKey(GENERAL_KEY);
  }, []);
  /** Puts back what a page refresh or minimise saved. */
  const restore = useCallback((key: string | null, saved: Record<string, string>) => {
    setOpenKey(key);
    setDrafts(saved);
  }, []);

  return { openKey, drafts, scrolls, leftKey, openChat, back, setDraft, reset, freshGeneral, restore };
}
