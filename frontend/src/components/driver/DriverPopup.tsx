'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Sparkle } from '@/components/dashboard/AiInsightParts';
import { DriverChat } from '@/components/driver/DriverChat';
import { Composer } from '@/components/assistant/Composer';
import { useAssistantVoice } from '@/hooks/useAssistantVoice';
import { HEAD_BTN_CLASS, TEXT } from '@/constants/assistant.styles';

const FOCUSABLE = 'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
const PHONE = '(max-width: 639px)';
const isPhone = () => typeof window !== 'undefined' && window.matchMedia(PHONE).matches;

/**
 * The driver's chat in the same place and look as the shipper and carrier assistant: a round button bottom right that opens
 * a floating window (full screen on a phone). No text box, voice or history: drivers have no AI, only the guided choices.
 * Stays mounted while closed, so the chat survives moving between the trip list and a trip.
 */
export function DriverPopup() {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState('');
  const [inbox, setInbox] = useState<{ id: number; text: string } | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [voiceUsed, setVoiceUsed] = useState(false);
  const seq = useRef(0);
  const send = useCallback((text: string) => {
    const t = text.trim();
    if (!t) return;
    seq.current += 1;
    setInbox({ id: seq.current, text: t });
  }, []);
  const voice = useAssistantVoice((t) => {
    setVoiceUsed(true);
    send(t);
  });
  const { cancel: cancelVoice } = voice;
  useEffect(() => {
    if (!open) cancelVoice();
  }, [open, cancelVoice]);
  const openRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  openRef.current = open;

  const close = useCallback(() => setOpen(false), []);
  const navigated = useCallback(() => {
    if (isPhone()) setOpen(false);
  }, []);
  const onNotices = useCallback((n: number) => {
    if (!openRef.current) setUnread((u) => u + n);
  }, []);

  useEffect(() => {
    if (open) {
      setUnread(0);
      setFocusKey((k) => k + 1);
    } else if (wasOpen.current) fabRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDocKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onDocKey);
    return () => document.removeEventListener('keydown', onDocKey);
  }, [open, close]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !isPhone()) return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (items.length === 0) return;
    const first = items[0]!;
    const last = items[items.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <button
        ref={fabRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        aria-controls="driver-popup"
        aria-label={unread ? `Open trip chat, ${unread} unread ${unread === 1 ? 'notice' : 'notices'}` : 'Open trip chat'}
        data-testid="assistant-open"
        className={`fixed bottom-20 right-4 z-40 h-14 w-14 items-center justify-center rounded-full bg-brand text-white shadow-[0_10px_30px_-4px_rgba(15,118,110,0.65),0_4px_10px_rgba(0,0,0,0.18)] transition hover:scale-105 hover:bg-brand-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:bottom-24 md:right-6 ${open ? 'hidden' : 'flex'}`}
      >
        <Sparkle size={24} className="text-white" />
        {unread > 0 && (
          <>
            <span aria-hidden="true" className="absolute inset-0 -z-10 rounded-full bg-brand/40 motion-safe:animate-ping" />
            <span data-testid="assistant-unread" className="absolute -right-1 -top-1 min-w-[22px] rounded-full border-2 border-white bg-tone-danger px-1 text-center text-[12px] font-bold leading-[18px] text-white">
              {unread > 9 ? '9+' : unread}
            </span>
          </>
        )}
      </button>

      <div
        id="driver-popup"
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="driver-popup-title"
        data-testid="assistant-panel"
        onKeyDown={onKeyDown}
        className={
          open
            ? 'assistant-font fixed inset-0 z-50 flex flex-col overflow-clip bg-canvas sm:inset-auto sm:bottom-4 sm:right-4 sm:h-[min(720px,calc(100dvh-2rem))] sm:w-[360px] lg:w-[372px] sm:rounded-2xl sm:border sm:border-line sm:shadow-float'
            : 'hidden'
        }
      >
        <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-brand-dark bg-brand-dark px-2 text-white">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15">
            <Sparkle size={16} className="text-white" />
          </span>
          <div className="mr-auto min-w-0">
            <h2 id="driver-popup-title" className={`truncate font-sans ${TEXT.title}`}>
              Trip chat
            </h2>
            <p className={`flex min-w-0 items-center gap-1.5 ${TEXT.meta} text-white/85`}>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-300" aria-hidden="true" />
              <span className="truncate">Online · update your trips with a tap</span>
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Close chat" title="Close" data-testid="assistant-close" className={HEAD_BTN_CLASS}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          <DriverChat open={open} onNavigate={navigated} onNotices={onNotices} inbox={inbox} />
        </div>
        <div className="shrink-0 border-t border-line bg-white px-2.5 py-2">
          <Composer
            placeholder='Type an update, e.g. "reached pickup"'
            secondary
            value={draft}
            onChange={setDraft}
            streaming={false}
            onSend={() => {
              if (!draft.trim()) return;
              send(draft);
              setDraft('');
            }}
            onStop={() => undefined}
            focusKey={focusKey}
            attachments={[]}
            attachProblems={[]}
            onAttach={() => undefined}
            onRemoveAttachment={() => undefined}
            voice={voice}
            showMic
            noAttach
          />
          {voice.enabled && voice.mode === 'browser' && voiceUsed && (
            <p className={`mt-1 ${TEXT.meta} text-ink-muted`} data-testid="assistant-voice-privacy">
              Your browser&apos;s speech service converts your voice to text.
            </p>
          )}
        </div>
      </div>
    </>
  );
}
