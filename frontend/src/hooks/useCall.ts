'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { useToast } from '@/components/ui/Toast';

/** POSTs to the carrier API and keeps the busy flag, the form-level message and the per-field messages. */
export function useCall(onDone: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [code, setCode] = useState('');
  const run = async (path: string, json: unknown, success?: string): Promise<boolean> => {
    const isForm = typeof FormData !== 'undefined' && json instanceof FormData;
    setBusy(true);
    setError('');
    setFields({});
    setCode('');
    try {
      await api(path, isForm ? { method: 'POST', body: json as FormData } : { method: 'POST', json });
      if (success) toast({ tone: 'success', title: success });
      onDone();
      return true;
    } catch (err) {
      const f = formErrors(err);
      setFields(f.fields);
      setError(f.message);
      setCode((err as { body?: { code?: string } })?.body?.code ?? '');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, fields, code };
}
