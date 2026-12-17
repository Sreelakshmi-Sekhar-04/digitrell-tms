import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import {
  ASSISTANT_ATTACH_ACCEPT,
  ASSISTANT_COUNTER_FROM,
  ASSISTANT_MAX_MESSAGE,
} from '@/constants/assistant.constants';
import type { AssistantVoice } from '@/hooks/useAssistantVoice';
import { VOICE_LANGS, VOICE_MAX_SECONDS } from '@/hooks/useAssistantVoice';
import { formatBytes } from '@/utils/assistant.utils';
import { TEXT } from '@/constants/assistant.styles';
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
  /** Quick-reply options are the main way to answer: draw the box lighter and flatter. */
  secondary?: boolean;
  /** Voice input; absent or disabled hides every voice control. */
  voice?: AssistantVoice;
  /** Show the small mic button (the empty chat has a big one instead). */
  showMic?: boolean;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const icon = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  'aria-hidden': true,
} as const;

export function MicIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

/** Language for the browser's speech service: a compact chip that opens a small menu. Browser mode only. */
export function VoiceLangPicker({ voice, up = false }: { voice: AssistantVoice; up?: boolean }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  if (voice.mode !== 'browser') return null;
  const current = VOICE_LANGS.find((l) => l.code === voice.lang) ?? VOICE_LANGS[0];
  return (
    <div ref={wrap} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Speaking language: ${current.label}. Change`}
        data-testid="assistant-voice-lang"
        title={voice.langSaved ? `Speaking language: ${current.label}` : `Speaking in ${current.label}. Tap to change.`}
        className={`inline-flex h-9 items-center gap-1 rounded-full border px-2 text-[12px] font-semibold leading-none hover:border-brand hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-11 ${voice.langSaved ? 'border-line-strong bg-white text-ink-soft' : 'border-brand bg-brand-tint text-brand-dark'}`}
      >
        <svg {...icon} width={13} height={13}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
        <span className="hidden sm:inline">{current.label}</span>
        <span className="sr-only sm:hidden">{current.label}</span>
        <svg {...icon} width={11} height={11}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label="Speaking language"
          className={`absolute left-0 z-30 max-h-64 w-44 overflow-y-auto rounded-xl border border-line bg-white py-1 shadow-float ${up ? 'bottom-full mb-1.5' : 'top-full mt-1.5'}`}
        >
          {VOICE_LANGS.map((l) => (
            <li key={l.code} role="option" aria-selected={l.code === voice.lang}>
              <button
                type="button"
                onClick={() => {
                  voice.setLang(l.code);
                  setOpen(false);
                }}
                className={`flex min-h-[36px] w-full items-center justify-between px-3 text-left text-[13px] hover:bg-brand-tint [@media(pointer:coarse)]:min-h-[44px] focus-visible:bg-brand-tint focus-visible:outline-none ${l.code === voice.lang ? 'font-semibold text-brand-dark' : 'text-ink'}`}
              >
                {l.label}
                {l.code === voice.lang && <span aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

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
  voice,
  showMic = true,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    ref.current?.focus();
  }, [focusKey]);
  // One row until the text needs more.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > el.clientHeight + 1) el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [value]);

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

  const voiceOn = !!voice?.enabled;
  const recording = voice?.phase === 'recording';
  const transcribing = voice?.phase === 'transcribing';
  const voiceStatus = recording
    ? `Recording, ${mmss(voice!.seconds)}. Press stop when you are done.`
    : transcribing
      ? 'Understanding what you said…'
      : '';

  const attachBtn =
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-canvas hover:text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-60';
  // Empty box and voice available: the round button is a mic. The (disabled) send button stays in the DOM, out of sight.
  const micMode = voiceOn && showMic && empty && !streaming && attachments.length === 0;
  const roundBtn =
    'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white shadow-sm transition-colors hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50';

  return (
    <div
      className={`rounded-3xl ${dragging ? 'bg-brand-tint ring-2 ring-brand' : ''}`}
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-brand-tint hover:text-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-60 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11';

  return (
    <div
      className={`rounded-xl border p-1 focus-within:border-brand ${secondary ? 'bg-canvas' : 'bg-white shadow-[0_6px_20px_rgba(23,33,43,.08)]'} ${dragging ? 'border-brand bg-brand-tint' : 'border-line'}`}
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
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
              <span className="shrink-0 text-[12px] text-ink-muted">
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
        <div role="alert" data-testid="assistant-attach-error" className="mb-2 px-1 text-[12px] text-tone-danger">
          {attachProblems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}
      {voiceOn && (
        <p role="status" aria-live="polite" data-testid="assistant-voice-status" className="sr-only">
          {voiceStatus}
        </p>
      )}
      {voiceOn && voice!.error && (
        <div role="alert" data-testid="assistant-voice-error" className="mb-2 flex items-start gap-2 px-1 text-[12px] text-tone-danger">
          <p className="min-w-0 flex-1 py-0.5">{voice!.error}</p>
          <button
            type="button"
            onClick={() => {
              voice!.clearError();
              void voice!.start();
            }}
            data-testid="assistant-voice-retry"
            className="-my-1.5 inline-flex min-h-[44px] shrink-0 items-center rounded-btn px-3 text-[13px] font-semibold text-brand-dark hover:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
          >
            Try again
          </button>
          <button type="button" onClick={voice!.clearError} aria-label="Dismiss voice message" className="-my-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-tone-danger-bg">
            <svg {...icon} width={14} height={14}>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
      )}
      {voiceOn && (recording || transcribing) ? (
<<<<<<< HEAD
<<<<<<< HEAD
        <div className="flex min-h-[48px] items-center gap-3 rounded-3xl border border-line bg-white px-3" data-testid="assistant-voice-bar">
=======
        <div className="flex min-h-[40px] items-center gap-3 rounded-lg bg-tone-danger-bg/60 px-2" data-testid="assistant-voice-bar">
>>>>>>> origin/main
=======
        <div className="flex min-h-[48px] items-center gap-3 rounded-3xl border border-line bg-white px-3" data-testid="assistant-voice-bar">
        <div className="flex min-h-[40px] items-center gap-3 rounded-lg bg-tone-danger-bg/60 px-2" data-testid="assistant-voice-bar">
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          {recording ? (
            <>
              <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-tone-danger" aria-hidden="true" />
              <span className="w-12 shrink-0 text-[14px] font-semibold tabular-nums text-ink">{mmss(voice!.seconds)}</span>
              {voice!.mode === 'browser' ? (
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink-soft" data-testid="assistant-voice-interim" lang={voice!.lang}>
                  {voice!.interim || 'Listening…'}
                </span>
              ) : (
              <span className="flex h-6 flex-1 items-center gap-[3px]" aria-hidden="true">
                {Array.from({ length: 16 }, (_, i) => (
                  <span
                    key={i}
                    className="w-1 rounded-full bg-brand transition-[height] duration-75"
                    style={{ height: `${Math.max(4, Math.round(voice!.level * 24 * (0.45 + 0.55 * Math.abs(Math.sin(i * 1.7)))))}px` }}
                  />
                ))}
              </span>
              )}
              <span className="hidden text-[12px] text-ink-muted sm:inline">max {mmss(VOICE_MAX_SECONDS)}</span>
              <button
                type="button"
                onClick={voice!.cancel}
                data-testid="assistant-mic-cancel"
                className="inline-flex h-9 min-w-[36px] items-center justify-center rounded-lg px-3 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-[44px] text-[13px] font-semibold text-ink-soft hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={voice!.stop}
                aria-label="Stop recording"
                aria-pressed={true}
                data-testid="assistant-mic-stop"
                className="inline-flex h-9 min-w-[36px] items-center justify-center gap-1.5 rounded-lg bg-tone-danger px-4 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-[44px] text-[13px] font-semibold text-white hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
                Stop
              </button>
            </>
          ) : (
            <>
              <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-brand border-t-transparent" aria-hidden="true" />
              <span className="flex-1 text-[13px] text-ink-soft">Understanding…</span>
              <button
                type="button"
                onClick={voice!.cancel}
                data-testid="assistant-mic-cancel"
                className="inline-flex h-9 min-w-[36px] items-center justify-center rounded-lg px-3 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-[44px] text-[13px] font-semibold text-ink-soft hover:bg-canvas focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              >
                Cancel
              </button>
            </>
          )}
        </div>
      ) : (
<<<<<<< HEAD
<<<<<<< HEAD
      <div className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 items-end gap-0.5 rounded-3xl border border-line-strong bg-white px-1 shadow-sm focus-within:border-brand focus-within:ring-1 focus-within:ring-brand">
=======
      <div className="flex items-center gap-1">
>>>>>>> origin/main
=======
      <div className="flex items-end gap-2">
        <div className="flex min-w-0 flex-1 items-end gap-0.5 rounded-3xl border border-line-strong bg-white px-1 shadow-sm focus-within:border-brand focus-within:ring-1 focus-within:ring-brand">
      <div className="flex items-center gap-1">
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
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
          placeholder="Ask anything…"
          data-testid="assistant-input"
<<<<<<< HEAD
<<<<<<< HEAD
          className="max-h-40 min-h-[44px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-3 text-[15px] leading-5 outline-none placeholder:text-ink-muted disabled:opacity-60"
        />
        </div>
=======
=======
          className="max-h-40 min-h-[44px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-3 text-[15px] leading-5 outline-none placeholder:text-ink-muted disabled:opacity-60"
        />
        </div>
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          title="Enter to send, Shift+Enter for a new line"
          aria-describedby="assistant-composer-hint"
          className={`max-h-32 min-h-[36px] min-w-0 flex-1 resize-none bg-transparent px-1 py-[7px] leading-5 outline-none placeholder:text-ink-muted disabled:opacity-60 [@media(pointer:coarse)]:min-h-[44px] [@media(pointer:coarse)]:py-[11px] ${TEXT.input}`}
        />
        {voiceOn && showMic && voice!.mode === 'browser' && !uploading && !failed && <VoiceLangPicker voice={voice!} up />}
        {voiceOn && showMic && (
          <button
            type="button"
            onClick={() => void voice!.start()}
            disabled={streaming}
            title={streaming ? 'Wait for the reply…' : undefined}
            aria-pressed={false}
            aria-label={streaming ? 'Voice input, wait for the reply' : 'Start voice input'}
            data-testid="assistant-mic"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-brand-dark hover:bg-brand-tint disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
          >
            <MicIcon size={18} />
          </button>
        )}
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
        {streaming ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            data-testid="assistant-stop"
<<<<<<< HEAD
<<<<<<< HEAD
            className={`${roundBtn} bg-ink hover:bg-ink-soft`}
=======
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink text-white hover:bg-ink-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
>>>>>>> origin/main
=======
            className={`${roundBtn} bg-ink hover:bg-ink-soft`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink text-white hover:bg-ink-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
          </button>
        ) : (
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          <>
            {micMode && (
              <button
                type="button"
                onClick={() => void voice!.start()}
                aria-pressed={false}
                aria-label="Start voice input"
                data-testid="assistant-mic"
                className={roundBtn}
              >
                <MicIcon size={20} />
              </button>
            )}
            <button
              type="button"
              onClick={onSend}
              disabled={blocked || busy}
              aria-label="Send"
              data-testid="assistant-send"
              className={micMode ? 'pointer-events-none absolute h-px w-px overflow-hidden opacity-0' : roundBtn}
              tabIndex={micMode ? -1 : 0}
              aria-hidden={micMode ? true : undefined}
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
          <button
            type="button"
            onClick={onSend}
            disabled={blocked || busy}
            aria-label="Send"
            data-testid="assistant-send"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink text-white transition-colors hover:bg-ink-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-40 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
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
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M3.4 20.4l17.5-7.5a1 1 0 0 0 0-1.8L3.4 3.6a.8.8 0 0 0-1.1.9L4 10.5l9 1.5-9 1.5-1.7 6a.8.8 0 0 0 1.1.9z" />
              </svg>
            </button>
          </>
        )}
      </div>
      )}
      {voiceOn && recording && voice!.mode === 'browser' && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 px-1 text-[12px] text-ink-muted">
          <span>Wrong language?</span>
          <VoiceLangPicker voice={voice!} up />
        </div>
      )}
<<<<<<< HEAD
<<<<<<< HEAD
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      <div className="mt-1 flex min-h-[8px] items-center justify-between gap-2 px-3 text-[11px] text-ink-muted">
        {voiceOn && streaming ? (
          <span data-testid="assistant-voice-wait">Wait for the reply to use voice…</span>
        ) : voiceOn && showMic && !recording && !transcribing && voice!.mode === 'browser' && !uploading && !failed ? (
          <span className="flex items-center gap-2">
            <VoiceLangPicker voice={voice!} up />
            <span className="hidden sm:inline">Enter to send, Shift+Enter for a new line</span>
          </span>
        ) : uploading || failed ? (
          <span>{uploading ? 'Uploading, then you can send.' : 'Remove the file that failed to send.'}</span>
        ) : (
          <span className="hidden sm:inline">Enter to send, Shift+Enter for a new line</span>
        )}
        {value.length >= ASSISTANT_COUNTER_FROM && (
          <span data-testid="assistant-counter" aria-live="polite">
            {value.length} / {ASSISTANT_MAX_MESSAGE}
          </span>
        )}
      </div>
<<<<<<< HEAD
=======
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
      <span id="assistant-composer-hint" className="sr-only">
        Enter to send, Shift+Enter for a new line.
      </span>
      {voiceOn && streaming && (
        <span data-testid="assistant-voice-wait" className="sr-only">
          Wait for the reply to use voice…
        </span>
      )}
      {(uploading || failed || value.length >= ASSISTANT_COUNTER_FROM) && (
        <div className="mt-1 flex items-center justify-between gap-2 px-1 text-[11px] text-ink-muted">
          <span>{uploading ? 'Uploading, then you can send.' : failed ? 'Remove the file that failed to send.' : ''}</span>
          {value.length >= ASSISTANT_COUNTER_FROM && (
            <span data-testid="assistant-counter" aria-live="polite">
              {value.length} / {ASSISTANT_MAX_MESSAGE}
            </span>
          )}
        </div>
      )}
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 86de106efe6e18ab63f14b2672b9dd3a1401629c
    </div>
  );
}
