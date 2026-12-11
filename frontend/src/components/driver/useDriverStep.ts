'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { useToast } from '@/components/ui/Toast';
import type { DriverTrip } from '@/types/driver.types';
import { postForm } from '@/utils/driver.utils';

/** Runs one driver action (JSON step or multipart upload) and hands the updated trip back. */
export function useDriverAction(tripId: string, onTrip: (t: DriverTrip) => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});

  const run = async (call: () => Promise<{ trip: DriverTrip }>, done: string) => {
    setBusy(true);
    setError('');
    setFields({});
    try {
      const res = await call();
      onTrip(res.trip);
      toast({ tone: 'success', title: done });
      return true;
    } catch (err) {
      const e = formErrors(err);
      setError(e.message);
      setFields(e.fields);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const step = (body: Record<string, unknown>, done: string) =>
    run(() => api<{ trip: DriverTrip }>(`/driver/trips/${tripId}/steps`, { method: 'POST', json: body }), done);
  const form = (path: string, data: FormData, done: string) =>
    run(() => postForm<{ trip: DriverTrip }>(`/driver/trips/${tripId}${path}`, data), done);
  return { busy, error, fields, step, form, clear: () => (setError(''), setFields({})) };
}
