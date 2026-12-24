'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { fixSpokenUnits } from '@/utils/speech-units.utils';

export const VOICE_MAX_SECONDS = 90;
export const VOICE_LANGS = [
  { code: 'en-IN', label: 'English (India)', short: 'EN' },
  { code: 'hi-IN', label: 'हिन्दी', short: 'हि' },
  { code: 'ta-IN', label: 'தமிழ்', short: 'த' },
  { code: 'ml-IN', label: 'മലയാളം', short: 'മ' },
  { code: 'te-IN', label: 'తెలుగు', short: 'తె' },
  { code: 'kn-IN', label: 'ಕನ್ನಡ', short: 'ಕ' },
  { code: 'mr-IN', label: 'मराठी', short: 'म' },
  { code: 'bn-IN', label: 'বাংলা', short: 'বা' },
  { code: 'gu-IN', label: 'ગુજરાતી', short: 'ગુ' },
  { code: 'pa-IN', label: 'ਪੰਜਾਬੀ', short: 'ਪੰ' },
] as const;
const LANG_KEY = 'assistant.voiceLang';
const SILENCE_MS = 3000;

/* Minimal Web Speech typings (not in lib.dom). */
interface SpeechAlt { transcript: string }
interface SpeechResult { isFinal: boolean; 0: SpeechAlt; length: number }
interface SpeechEvent { resultIndex: number; results: ArrayLike<SpeechResult> }
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: SpeechEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onspeechend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type RecognitionCtor = new () => Recognition;
function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
function initialLang(): string {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved && VOICE_LANGS.some((l) => l.code === saved)) return saved;
  } catch { /* storage blocked */ }
  const nav = typeof navigator !== 'undefined' ? navigator.language : '';
  return VOICE_LANGS.find((l) => l.code.toLowerCase() === nav.toLowerCase())?.code ?? VOICE_LANGS.find((l) => l.code.split('-')[0] === nav.split('-')[0])?.code ?? 'en-IN';
}
function hasSavedLang(): boolean {
  try {
    return !!localStorage.getItem(LANG_KEY);
  } catch {
    return false;
  }
}
function speechError(code: string): string | null {
  switch (code) {
    case 'aborted': return null;
    case 'not-allowed':
    case 'service-not-allowed': return 'Microphone access is blocked. Allow it in your browser settings, or type your message instead.';
    case 'no-speech': return "I didn't hear anything. Try again, or type your message.";
    case 'audio-capture': return 'No microphone found. Type your message instead.';
    case 'network': return "Speech recognition needs an internet connection (Chrome sends your voice to Google's speech service). Check your connection, try Microsoft Edge, or type your message.";
    case 'language-not-supported': return 'Your browser cannot understand this language. Pick another one, or type your message.';
    default: return 'Voice input did not work. Type your message instead.';
  }
}

export type VoicePhase = 'idle' | 'recording' | 'transcribing';

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

function pickMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported?.(m));
}

function micError(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Microphone access is blocked. Allow it in your browser settings, or type your message instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return 'No microphone found. Type your message instead.';
  return 'Could not start the microphone. Type your message instead.';
}

/** Records speech, has the backend transcribe it, and hands the text to `onText`. Hidden when the backend says voice is off. */
export function useAssistantVoice(onText: (text: string) => void) {
  const [serverVoice, setServerVoice] = useState<boolean | null>(null);
  const [lang, setLangState] = useState('en-IN');
  const [langSaved, setLangSaved] = useState(true);
  const langRef = useRef('en-IN');
  const endingRef = useRef(false);
  const restartedRef = useRef(false);
  const switchRef = useRef(false);
  const [interim, setInterim] = useState('');
  const speechRef = useRef<Recognition | null>(null);
  const finalRef = useRef('');
  const interimRef = useRef('');
  const silenceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechFailedRef = useRef(false);
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rafRef = useRef<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = (text) => onText(fixSpokenUnits(text));

  const supported =
    typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

  const browserCapable = typeof window !== 'undefined' && recognitionCtor() !== null;
  const mode: 'azure' | 'browser' | null =
    serverVoice === null ? null : serverVoice ? 'azure' : browserCapable ? 'browser' : null;
  const enabled = mode !== null;
  const setLang = useCallback((code: string) => {
    setLangState(code);
    setLangSaved(true);
    langRef.current = code;
    // Changing language mid-recording restarts listening in the new language.
    if (speechRef.current) {
      switchRef.current = true;
      speechRef.current.abort();
    }
    try { localStorage.setItem(LANG_KEY, code); } catch { /* storage blocked */ }
  }, []);

  useEffect(() => {
    let alive = true;
    api<{ enabled: boolean }>('/assistant/voice')
      .then((r) => alive && setServerVoice(r.enabled === true))
      .catch(() => alive && setServerVoice(false));
    const l = initialLang();
    setLangState(l);
    langRef.current = l;
    setLangSaved(hasSavedLang());
    return () => {
      alive = false;
    };
  }, []);

  const release = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    if (silenceRef.current) clearTimeout(silenceRef.current);
    silenceRef.current = null;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    void ctxRef.current?.close().catch(() => undefined);
    ctxRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setLevel(0);
  }, []);

  useEffect(
    () => () => {
      cancelledRef.current = true;
      abortRef.current?.abort();
      speechRef.current?.abort();
      if (recRef.current && recRef.current.state !== 'inactive') recRef.current.stop();
      release();
    },
    [release],
  );

  const transcribe = useCallback(async (blob: Blob, mime: string) => {
    setPhase('transcribing');
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const ext = mime.includes('mp4') ? 'm4a' : 'webm';
      const fd = new FormData();
      fd.append('audio', blob, `voice.${ext}`);
      const r = await api<{ text: string }>('/assistant/transcribe', { method: 'POST', body: fd, signal: ac.signal });
      const text = (r.text ?? '').trim();
      if (!text) setError("I couldn't hear anything. Try again, or type your message.");
      else onTextRef.current(text);
    } catch (e) {
      if (!ac.signal.aborted)
        setError((e as { message?: string })?.message || 'Voice input is not available right now. Type your message instead.');
    } finally {
      abortRef.current = null;
      setPhase('idle');
    }
  }, []);

  const stop = useCallback(() => {
    endingRef.current = true;
    if (speechRef.current) {
      speechRef.current.stop();
      return;
    }
    const rec = recRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  }, []);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    endingRef.current = true;
    abortRef.current?.abort();
    if (speechRef.current) {
      speechRef.current.abort();
      return;
    }
    const rec = recRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
    else {
      release();
      setPhase('idle');
    }
  }, [release]);

  /** One browser recognition session. `base` is text kept from an earlier session of the same recording. */
  const launch = useCallback(
    function run(base: string, language: string): boolean {
      const Ctor = recognitionCtor();
      if (!Ctor) return false;
      const sr = new Ctor();
      sr.lang = language;
      sr.interimResults = true;
      sr.continuous = true;
      finalRef.current = '';
      interimRef.current = '';
      const armSilence = () => {
        if (silenceRef.current) clearTimeout(silenceRef.current);
        silenceRef.current = setTimeout(() => {
          endingRef.current = true;
          sr.stop();
        }, SILENCE_MS);
      };
      sr.onresult = (ev) => {
        let fin = '';
        let tmp = '';
        for (let i = 0; i < ev.results.length; i++) {
          const r = ev.results[i]!;
          if (r.isFinal) fin += r[0].transcript;
          else tmp += r[0].transcript;
        }
        finalRef.current = fin;
        interimRef.current = tmp;
        setInterim((base + ' ' + fin + ' ' + tmp).trim());
        armSilence();
      };
      sr.onspeechend = armSilence;
      sr.onerror = (ev) => {
        const msg = speechError(ev.error);
        if (msg) {
          speechFailedRef.current = true;
          setError(msg);
        }
      };
      sr.onend = () => {
        if (speechRef.current !== sr) return;
        speechRef.current = null;
        const text = (base + ' ' + finalRef.current + ' ' + interimRef.current).trim();
        if (switchRef.current) {
          switchRef.current = false;
          setInterim('');
          run('', langRef.current);
          return;
        }
        // The browser ended the session by itself mid-recording: keep what was heard and listen once more.
        if (!endingRef.current && !cancelledRef.current && !speechFailedRef.current && !restartedRef.current) {
          restartedRef.current = true;
          if (run(text, langRef.current)) return;
        }
        release();
        setPhase('idle');
        setInterim('');
        if (cancelledRef.current || speechFailedRef.current) return;
        if (!text) setError("I didn't hear anything. Try again, or type your message.");
        else onTextRef.current(text);
      };
      speechRef.current = sr;
      try {
        sr.start();
      } catch {
        speechRef.current = null;
        return false;
      }
      return true;
    },
    [release],
  );

  const start = useCallback(async () => {
    if (phase !== 'idle') return;
    setError(null);
    if (mode === 'browser') {
      finalRef.current = '';
      interimRef.current = '';
      speechFailedRef.current = false;
      cancelledRef.current = false;
      endingRef.current = false;
      restartedRef.current = false;
      switchRef.current = false;
      setInterim('');
      if (!launch('', langRef.current)) {
        setError('Voice input did not work. Type your message instead.');
        return;
      }
      setSeconds(0);
      setPhase('recording');
      const began = Date.now();
      timerRef.current = setInterval(() => {
        const sec = Math.floor((Date.now() - began) / 1000);
        setSeconds(sec);
        if (sec >= VOICE_MAX_SECONDS) stop();
      }, 250);
      return;
    }
    if (!supported) {
      setError('Voice input is not supported in this browser. Type your message instead.');
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      setError(micError(e));
      return;
    }
    streamRef.current = stream;
    const mime = pickMime();
    let rec: MediaRecorder;
    try {
      rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      release();
      setError('Voice input is not supported in this browser. Type your message instead.');
      return;
    }
    const type = rec.mimeType || mime || 'audio/webm';
    chunksRef.current = [];
    cancelledRef.current = false;
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      release();
      recRef.current = null;
      if (cancelledRef.current || chunksRef.current.length === 0) {
        setPhase('idle');
        return;
      }
      void transcribe(new Blob(chunksRef.current, { type }), type);
    };
    recRef.current = rec;
    rec.start();
    setSeconds(0);
    setPhase('recording');
    const began = Date.now();
    timerRef.current = setInterval(() => {
      const s = Math.floor((Date.now() - began) / 1000);
      setSeconds(s);
      if (s >= VOICE_MAX_SECONDS) stop();
    }, 250);
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        ctxRef.current = ctx;
        const an = ctx.createAnalyser();
        an.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(an);
        const data = new Uint8Array(an.frequencyBinCount);
        const tick = () => {
          an.getByteTimeDomainData(data);
          let peak = 0;
          for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
          setLevel(Math.min(1, peak / 64));
          rafRef.current = requestAnimationFrame(tick);
        };
        tick();
      }
    } catch {
      /* the meter is optional */
    }
  }, [phase, supported, mode, launch, release, transcribe, stop]);

  return { enabled, mode, lang, langSaved, setLang, interim, phase, seconds, level, error, clearError: () => setError(null), start, stop, cancel };
}

export type AssistantVoice = ReturnType<typeof useAssistantVoice>;
