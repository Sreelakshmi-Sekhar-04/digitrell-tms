'use client';

import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { useToast } from '@/components/ui/Toast';
import type { LoadDetail } from '@/types/carrier.types';

/** Runs the LR calls and returns field errors for inline display. */
export function useLrCall(load: LoadDetail, onDone: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const call = async (path: string, json: unknown, ok: { title: string; text?: string }) => {
    setBusy(true);
    setError('');
    try {
      await api(`/carrier/loads/${load.id}/${path}`, { method: 'POST', json });
      toast({ tone: 'success', ...ok });
      onDone();
      return {} as Record<string, string>;
    } catch (err) {
      const f = formErrors(err);
      if (!Object.keys(f.fields).length)
        setError(err instanceof ApiError && err.body.code === 'NO_LR_SERIES' ? 'NO_LR_SERIES' : f.message);
      return f.fields;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, call };
}
