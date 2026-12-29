'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, tokenStore } from '../lib/api';
import { onDataChange } from '../lib/dataSync';

// Stale-while-revalidate cache, keyed by session token + URL. Cached data shows at once, then refreshes.
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();
const keyOf = (path: string) => `${tokenStore.get() ?? ''}|${path}`;

function fetchShared<T>(path: string, fresh = false): Promise<T> {
  const key = keyOf(path);
  let p = fresh ? undefined : (inflight.get(key) as Promise<T> | undefined);
  if (!p) {
    p = api<T>(path)
      .then((d) => {
        cache.set(key, d);
        return d;
      })
      .finally(() => {
        if (inflight.get(key) === p) inflight.delete(key);
      });
    inflight.set(key, p);
  }
  return p;
}

/** Loads `path` on mount; exposes data, error, loading and reload(). Repeat visits show cached data first. */
export function useApi<T>(path: string | null, opts: { live?: boolean } = {}) {
  const [data, setData] = useState<T | null>(() => (path ? ((cache.get(keyOf(path)) as T) ?? null) : null));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(() => !!path && !cache.has(keyOf(path)));

  const reload = useCallback(async () => {
    if (!path) return;
    if (cache.has(keyOf(path))) setData(cache.get(keyOf(path)) as T);
    else setLoading(true);
    setError(null);
    try {
      setData(await fetchShared<T>(path));
    } catch (err) {
      setError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Live: read again quietly (no skeleton, scroll kept, same data = no re-render) when something changed in the app
  // or another tab, and when the window comes back into view.
  const live = opts.live !== false;
  const quiet = useCallback(async () => {
    if (!path) return;
    try {
      const next = await fetchShared<T>(path, true);
      setData((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    } catch {
      /* keep what is shown; the next change or focus tries again */
    }
  }, [path]);
  const quietRef = useRef(quiet);
  quietRef.current = quiet;
  useEffect(() => {
    if (!live || !path) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastFocus = 0;
    const soon = () => {
      if (timer) return; // one read for a burst of changes
      timer = setTimeout(() => {
        timer = null;
        void quietRef.current();
      }, 250);
    };
    const off = onDataChange(soon);
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - lastFocus < 10_000) return;
      lastFocus = Date.now();
      soon();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      off();
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [live, path]);

  return { data, setData, error, loading, reload };
}

/** Field errors from a 400/409 response, or a general message. */
export function formErrors(err: unknown): { fields: Record<string, string>; message: string } {
  if (err instanceof ApiError) return { fields: err.body.fields ?? {}, message: err.body.message };
  return { fields: {}, message: 'Something went wrong. Please try again.' };
}
