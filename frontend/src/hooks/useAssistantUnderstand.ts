'use client';

import { useCallback } from 'react';
import { api } from '@/lib/api';
import type { UnderstandRequest, UnderstandResponse } from '@/types/assistant.types';

/**
 * POST /assistant/understand. Resolves the response, or null on any failure (network, 404 when the route is not
 * deployed, 5xx, an answer that is not the contract), so the caller falls back to the old rules and the AI.
 */
export function useAssistantUnderstand() {
  return useCallback(async (req: UnderstandRequest): Promise<UnderstandResponse | null> => {
    try {
      const r = await api<UnderstandResponse>('/assistant/understand', { method: 'POST', json: req });
      if (!r || typeof r.next !== 'string' || typeof r.conversationId !== 'string') return null;
      return { ...r, reply: typeof r.reply === 'string' ? r.reply : '', options: Array.isArray(r.options) ? r.options : [] };
    } catch {
      return null;
    }
  }, []);
}
