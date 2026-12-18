'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { driverApi } from '@/lib/driver-api';
import { isSettled } from '@/utils/driver-chat.utils';
import type { DriverChatView, DriverErrorKind, UpdateType } from '@/types/driver-chat.types';

const statusOf = (err: unknown) => (err instanceof ApiError ? err.status : -1);

/** The server's messages are in English, so known codes become one of our translated messages. */
export function driverErrorKind(err: unknown): DriverErrorKind {
  if (!(err instanceof ApiError)) return 'general';
  if (err.status === 0) return 'offline';
  if (err.status === 429) return 'busy';
  if (err.body.code === 'FILE_TOO_LARGE') return 'fileTooBig';
  if (err.body.code === 'FILE_TYPE' || err.body.code === 'BAD_UPLOAD') return 'fileType';
  return 'general';
}

/**
 * The driver's trip and its updates over a weak connection. An update can be saved while its reply is lost, so
 * after any failed try the trip is read again first, and sent again only when that update is not in it.
 */
export function useDriverChat(token: string) {
  const [view, setView] = useState<DriverChatView | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'ended' | 'failed'>('loading');
  const [loadError, setLoadError] = useState<DriverErrorKind>('offline');
  const [sending, setSending] = useState<UpdateType | null>(null);
  const [error, setError] = useState<{ type: UpdateType; kind: DriverErrorKind } | null>(null);

  const current = useRef<DriverChatView | null>(null);
  /** The trip as it was before an update that failed, by kind of update. */
  const failed = useRef(new Map<UpdateType, DriverChatView>());
  const busy = useRef(false);
  const reading = useRef(false);
  /** Goes up when an update starts and ends: a refresh asked for before that is out of date. */
  const changes = useRef(0);

  const read = useCallback(() => driverApi<DriverChatView>(token, ''), [token]);

  const apply = useCallback((v: DriverChatView) => {
    current.current = v;
    failed.current.forEach((before, type) => {
      if (!isSettled(type, before, v)) return;
      failed.current.delete(type);
      setError((e) => (e?.type === type ? null : e));
    });
    setView(v);
    setPhase('ready');
  }, []);

  const end = useCallback(() => {
    current.current = null;
    setView(null);
    setPhase('ended');
  }, []);

  const refresh = useCallback(async () => {
    if (busy.current || reading.current) return;
    reading.current = true;
    const asked = changes.current;
    try {
      const v = await read();
      if (asked === changes.current) apply(v);
    } catch (err) {
      if (statusOf(err) === 410) end();
      else if (!current.current) {
        setLoadError(driverErrorKind(err));
        setPhase('failed');
      } // a trip that is already showing stays; the next refresh tries again
    } finally {
      reading.current = false;
    }
  }, [read, apply, end]);

  const retryLoad = () => {
    setPhase('loading');
    refresh();
  };

  // Entries made by the carrier appear when the page is looked at again or the connection is back.
  useEffect(() => {
    refresh();
    const onLook = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', onLook);
    window.addEventListener('online', onLook);
    document.addEventListener('visibilitychange', onLook);
    return () => {
      window.removeEventListener('focus', onLook);
      window.removeEventListener('online', onLook);
      document.removeEventListener('visibilitychange', onLook);
    };
  }, [refresh]);

  // A waiting driver keeps the page open: look every 30 s.
  const waiting = view?.step === 'WAIT';
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => document.visibilityState === 'visible' && refresh(), 30_000);
    return () => clearInterval(timer);
  }, [waiting, refresh]);

  const send = async (type: UpdateType, path: string, init: { json?: unknown; body?: BodyInit }) => {
    const start = current.current;
    if (busy.current || !start) return;
    busy.current = true;
    changes.current++;
    setSending(type);
    setError(null);
    const before = failed.current.get(type) ?? start;
    try {
      if (failed.current.has(type)) {
        const now = await read();
        apply(now);
        if (isSettled(type, before, now)) return;
      }
      try {
        const v = await driverApi<DriverChatView>(token, path, { method: 'POST', ...init });
        failed.current.delete(type);
        apply(v);
      } catch (err) {
        if (![409, 410].includes(statusOf(err))) throw err;
        // Someone else moved the trip on, or the link ended: only the trip itself can say which.
        const now = await read();
        failed.current.delete(type);
        apply(now);
        if (!isSettled(type, before, now)) setError({ type, kind: 'changed' });
      }
    } catch (err) {
      if (statusOf(err) === 410) return end();
      failed.current.set(type, before);
      setError({ type, kind: driverErrorKind(err) });
    } finally {
      changes.current++;
      busy.current = false;
      setSending(null);
    }
  };

  return { view, phase, loadError, sending, error, send, refresh, retryLoad };
}

export type DriverChatState = ReturnType<typeof useDriverChat>;
