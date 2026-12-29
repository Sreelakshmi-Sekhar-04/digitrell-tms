'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { onDataChange } from '@/lib/dataSync';
import type { DriverTrip } from '@/types/driver.types';

/** One trip of the signed-in driver. `notFound` is the "not assigned to you" state (404). */
export function useDriverTrip(id: string | null) {
  const [trip, setTrip] = useState<DriverTrip | null>(null);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(!!id);

  const reload = useCallback(async () => {
    if (!id) return;
    try {
      const r = await api<{ trip: DriverTrip }>(`/driver/trips/${id}`);
      setTrip(r.trip);
      setError('');
      setNotFound(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
        setTrip(null);
      } else setError(err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    setLoading(!!id);
    reload();
  }, [id, reload]);

  // A change elsewhere (the carrier's page or chat, another tab) refreshes the trip in place.
  useEffect(() => onDataChange(() => void reload()), [reload]);

  return { trip, error, notFound, loading, reload };
}

/** Runs one update at a time: a second tap while one is running is ignored. Returns the API's error message, or '' on success. */
export function useOneAtATime() {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<string> => {
    if (lock.current) return '';
    lock.current = true;
    setBusy(true);
    try {
      await fn();
      return '';
    } catch (err) {
      return err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.';
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
