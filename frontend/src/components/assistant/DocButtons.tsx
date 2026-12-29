'use client';

import { useState } from 'react';
import { CARD_CLASS, TEXT, optionClass } from '@/constants/assistant.styles';
import { openChatDoc } from '@/utils/document.utils';
import type { ChatDoc } from '@/types/assistant.types';

/**
 * A shipment's documents in the chat, each with View (new tab) and Download. The window is opened in the tap itself so a
 * phone does not block it. Works in old messages too (documents do not go stale), so it sits outside a locked message.
 */
export function DocButtons({ docs, testId = 'assistant-docs' }: { docs: ChatDoc[]; testId?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (d: ChatDoc, mode: 'view' | 'download') => {
    setBusy(`${d.key}:${mode}`);
    try {
      await openChatDoc(d, mode);
    } finally {
      setBusy(null);
    }
  };
  return (
    <ul aria-label="Documents" data-testid={testId} className="mt-1.5 flex w-full min-w-0 flex-col gap-1.5">
      {docs.map((d) => (
        <li key={d.key} data-testid="assistant-doc" data-doc={d.key} data-void={d.void ? 'true' : undefined} className={`${CARD_CLASS} flex min-w-0 flex-col gap-1.5`}>
          <span className={`min-w-0 break-words ${TEXT.body} text-ink`}>
            <span className={`font-semibold ${d.void ? 'text-ink-muted line-through' : ''}`}>{d.label}</span>
            {d.void && <span className="ml-1.5 rounded-full bg-tone-neutral-bg px-1.5 text-[11px] font-semibold text-tone-neutral">Void</span>}
            {d.sub && <span className={`block ${TEXT.support} text-ink-muted`}>{d.sub}</span>}
            {!d.path && !d.void && <span className={`block ${TEXT.support} text-ink-muted`}>Number only, no file to open</span>}
          </span>
          {d.path && (
            <span className="flex flex-wrap gap-[5px]">
              <button type="button" disabled={!!busy} onClick={() => run(d, 'view')} data-testid="doc-view" aria-label={`View ${d.label}`} className={optionClass(false)}>
                {busy === `${d.key}:view` ? 'Opening…' : 'View'}
              </button>
              <button type="button" disabled={!!busy} onClick={() => run(d, 'download')} data-testid="doc-download" aria-label={`Download ${d.label}`} className={optionClass(false)}>
                {busy === `${d.key}:download` ? 'Saving…' : 'Download'}
              </button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
