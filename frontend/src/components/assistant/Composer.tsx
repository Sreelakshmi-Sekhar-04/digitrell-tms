import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import {
  ASSISTANT_ATTACH_ACCEPT,
  ASSISTANT_COUNTER_FROM,
  ASSISTANT_MAX_MESSAGE,
} from '@/constants/assistant.constants';
import { formatBytes } from '@/utils/assistant.utils';
import type { PendingAttachment } from '@/types/assistant.types';

interface Props {
  value: string;
  onChange: (v: string) => void;
  streaming: boolean;
  onSend: () => void;
  onStop: () => void;
  focusKey: number;
  attachments: PendingAttachment[];
  attachProblems: string[];
  onAttach: (files: File[]) => void;
  onRemoveAttachment: (key: string) => void;
  /** Something else is answering (an AI insight question): sending waits, there is nothing to stop. */
  busy?: boolean;
}

const icon = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  'aria-hidden': true,
} as const;

export function Composer({
  value,
  onChange,
  streaming,
  onSend,
  onStop,
  focusKey,
  attachments,
  attachProblems,
  onAttach,
  onRemoveAttachment,
  busy = false,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    ref.current?.focus();
  }, [focusKey]);

  const uploading = attachments.some((a) => a.status === 'uploading');
  const failed = attachments.some((a) => a.status === 'error');
  const empty = value.trim() === '';
  const blocked = empty || uploading || failed;
  const canSend = () => !streaming && !busy && !blocked;

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSend()) onSend();
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      e.preventDefault();
      onAttach(files);
    }
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) onAttach(files);
  };
  const picked = (e: React.ChangeEvent<HTMLInputElement>) => {
    onAttach(Array.from(e.target.files ?? []));
    e.target.value = '';
  };

  const attachBtn =
    'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-canvas hover:text-brand-dark disabled:opacity-60';

  return (
    <div
      className={`rounded-2xl border bg-white p-2 shadow-[0_6px_20px_rgba(23,33,43,.08)] focus-within:border-brand ${dragging ? 'border-brand bg-brand-tint' : 'border-line'}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={onDrop}
      data-testid="assistant-composer"
    >
      {attachments.length > 0 && (
        <ul aria-label="Attached files" className="mb-2 flex flex-wrap gap-2 px-1">
          {attachments.map((a) => (
            <li
              key={a.key}
              data-testid="assistant-attachment-chip"
              data-status={a.status}
              className={`flex min-h-[36px] max-w-full items-center gap-2 rounded-full border px-3 text-[13px] ${a.status === 'error' ? 'border-[#E9B8B8] bg-tone-danger-bg text-tone-danger' : 'border-line-strong bg-white text-ink'}`}
            >
              <span className="min-w-0 max-w-[180px] truncate">{a.name}</span>
              <span className="shrink-0 text-xs text-ink-muted">
                {a.status === 'uploading'
                  ? `Uploading ${a.progress}%`
                  : a.status === 'error'
                    ? (a.error ?? 'Upload failed')
                    : formatBytes(a.size)}
              </span>
              <button
                type="button"
                onClick={() => onRemoveAttachment(a.key)}
                aria-label={`Remove ${a.name}`}
                data-testid="assistant-attachment-remove"
                className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-brand-tint"
              >
                <svg {...icon} width={14} height={14}>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {attachProblems.length > 0 && (
        <div role="alert" data-testid="assistant-attach-error" className="mb-2 px-1 text-[13px] text-tone-danger">
          {attachProblems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      <div className="flex items-end gap-1.5">
        <input
          ref={fileRef}
          type="file"
          accept={ASSISTANT_ATTACH_ACCEPT}
          multiple
          hidden
          onChange={picked}
          data-testid="assistant-file-input"
        />
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={picked} />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={streaming}
          aria-label="Attach a file (JPG, PNG or PDF, up to 5 MB)"
          data-testid="assistant-attach"
          className={attachBtn}
        >
          <svg {...icon}>
            <path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => cameraRef.current?.click()}
          disabled={streaming}
          aria-label="Take a photo"
          data-testid="assistant-camera"
          className={`${attachBtn} md:hidden`}
        >
          <svg {...icon}>
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
        </button>
        <textarea
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          disabled={streaming}
          maxLength={ASSISTANT_MAX_MESSAGE}
          rows={1}
          aria-label="Your question"
          placeholder="Ask anything, or tell me what to do…"
          data-testid="assistant-input"
          className="max-h-40 min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-[15px] outline-none placeholder:text-ink-muted disabled:opacity-60"
        />
        {streaming ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            data-testid="assistant-stop"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-white hover:bg-ink-soft"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSend}
            disabled={blocked || busy}
            aria-label="Send"
            data-testid="assistant-send"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink text-white transition-colors hover:bg-ink-soft disabled:opacity-40"
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          </button>
        )}
      </div>
      <div className="mt-1 flex justify-between gap-2 px-1 text-[11px] text-ink-muted">
        <span>
          {uploading
            ? 'Uploading, then you can send.'
            : failed
              ? 'Remove the file that failed to send.'
              : 'Enter to send, Shift+Enter for a new line'}
        </span>
        {value.length >= ASSISTANT_COUNTER_FROM && (
          <span data-testid="assistant-counter" aria-live="polite">
            {value.length} / {ASSISTANT_MAX_MESSAGE}
          </span>
        )}
      </div>
    </div>
  );
}
