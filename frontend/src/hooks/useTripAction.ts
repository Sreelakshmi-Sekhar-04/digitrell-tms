import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useToast } from '@/components/ui/Toast';

/** Runs a POST and reports the result; returns field errors for inline display. */
export function useTripAction(onChanged: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, path: string, body: unknown, ok: { title: string; text?: string }) => {
    setBusy(key);
    try {
      await api(path, { method: 'POST', json: body });
      toast({ tone: 'success', ...ok });
      onChanged();
      return {} as Record<string, string>;
    } catch (err) {
      if (err instanceof ApiError && err.body.fields) return err.body.fields;
      toast({
        tone: 'error',
        title: err instanceof ApiError ? err.body.message : 'Something went wrong. Please try again.',
      });
      onChanged();
      return {};
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}
