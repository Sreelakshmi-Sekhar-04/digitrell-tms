import { useEffect } from 'react';
import { Button } from '@/components/ui/Button';
import { dateTimeIST } from '@/utils/date.utils';
import type { AssistantConversation } from '@/types/assistant.types';

interface Props {
  conversations: AssistantConversation[] | null;
  failed: boolean;
  activeId: string | null;
  onLoad: () => void | Promise<void>;
  onOpen: (id: string) => void;
}

export function ConversationList({ conversations, failed, activeId, onLoad, onOpen }: Props) {
  useEffect(() => {
    onLoad();
  }, [onLoad]);
  return (
    <div className="flex-1 overflow-y-auto px-3 py-3" data-testid="assistant-history">
      {failed ? (
        <div role="alert" className="text-[14px]">
          <p>Your past chats could not be loaded.</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={onLoad}>
            Try again
          </Button>
        </div>
      ) : conversations === null ? (
        <p className="text-[14px] text-ink-muted">Loading…</p>
      ) : conversations.length === 0 ? (
        <p className="text-[14px] text-ink-muted">No past chats yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {conversations.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => onOpen(c.id)}
                aria-current={c.id === activeId ? 'true' : undefined}
                data-testid="assistant-conversation"
                className={`flex min-h-[44px] w-full flex-col items-start rounded-lg border px-3 py-1.5 text-left hover:bg-brand-tint ${c.id === activeId ? 'border-brand bg-brand-tint' : 'border-line-strong bg-white'}`}
              >
                <span className="line-clamp-2 text-[14px] font-semibold">{c.title || 'Untitled chat'}</span>
                <span className="text-[12px] text-ink-muted">{dateTimeIST(c.updatedAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
