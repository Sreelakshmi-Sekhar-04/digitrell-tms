'use client';

import { useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { EWB_ERROR_TEXT } from '@/constants/eway.constants';

export interface EwbCallError {
  code: string;
  message: string;
  fields: Record<string, string>;
}

/** The text to show for an e-way bill error: a plain line for known codes, plus the server's own reason. */
export const ewbErrorText = (e: EwbCallError) => {
  const plain = EWB_ERROR_TEXT[e.code];
  if (!plain) return e.message;
  return e.message && !plain.includes(e.message) && e.code !== 'EWB_DATA_MISSING' ? `${plain} (${e.message})` : plain;
};

/** One e-way bill request at a time: a second click while one is running is ignored. */
export function useEwbCall() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<EwbCallError | null>(null);
  const lock = useRef(false);
  const run = async <T,>(path: string, method: 'POST' | 'GET', json?: unknown): Promise<T | null> => {
    if (lock.current) return null;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      return await api<T>(path, method === 'POST' ? { method, json: json ?? {} } : { method });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? { code: err.body.code ?? '', message: err.body.message, fields: err.body.fields ?? {} }
          : { code: '', message: 'Something went wrong. Please try again.', fields: {} },
      );
      return null;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  return { run, busy, error, setError };
}
