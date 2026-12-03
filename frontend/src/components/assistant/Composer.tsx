import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { ASSISTANT_COUNTER_FROM, ASSISTANT_MAX_MESSAGE } from '@/constants/assistant.constants';

interface Props {
  value: string;
  onChange: (v: string) => void;
  streaming: boolean;
  onSend: () => void;
  onStop: () => void;
  focusKey: number;
}

export function Composer({ value, onChange, streaming, onSend, onStop, focusKey }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [focusKey]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!streaming && value.trim()) onSend();
    }
  };
  const empty = value.trim() === '';

  return (
    <div className="border-t border-line bg-[#FAFBFB] px-4 py-3">
      <div className="flex items-end gap-2">
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={streaming}
          maxLength={ASSISTANT_MAX_MESSAGE}
          rows={2}
          aria-label="Your question"
          placeholder="Ask about a trip, approval or quote"
          data-testid="assistant-input"
          className="max-h-40 min-h-[44px] flex-1 resize-none rounded-btn border border-line-strong bg-white px-3 py-2.5 text-sm disabled:bg-[#F1F5F4]"
        />
        {streaming ? (
          <Button variant="secondary" onClick={onStop} data-testid="assistant-stop">
            Stop
          </Button>
        ) : (
          <Button onClick={onSend} disabled={empty} data-testid="assistant-send">
            Send
          </Button>
        )}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-ink-muted">
        <span>Enter to send, Shift+Enter for a new line</span>
        {value.length >= ASSISTANT_COUNTER_FROM && (
          <span data-testid="assistant-counter" aria-live="polite">
            {value.length} / {ASSISTANT_MAX_MESSAGE}
          </span>
        )}
      </div>
    </div>
  );
}
