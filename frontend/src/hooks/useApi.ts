'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, tokenStore } from '../lib/api';

// Stale-while-revalidate cache, keyed by session token + URL. Cached data shows at once, then refreshes.
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();
const keyOf = (path: string) => `${tokenStore.get() ?? ''}|${path}`;

function fetchShared<T>(path: string): Promise<T> {
  const key = keyOf(path);
  let p = inflight.get(key) as Promise<T> | undefined;
  if (!p) {
    p = api<T>(path)
      .then((d) => {
        cache.set(key, d);
        return d;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/** Loads `path` on mount; exposes data, error, loading and reload(). Repeat visits show cached data first. */
export function useApi<T>(path: string | null) {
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

  return { data, setData, error, loading, reload };
}

/** Field errors from a 400/409 response, or a general message. */
export function formErrors(err: unknown): { fields: Record<string, string>; message: string } {
  if (err instanceof ApiError) return { fields: err.body.fields ?? {}, message: err.body.message };
  return { fields: {}, message: 'Something went wrong. Please try again.' };
}
