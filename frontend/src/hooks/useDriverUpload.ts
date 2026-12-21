'use client';

import { useCallback, useRef, useState } from 'react';
import { formErrors } from '@/hooks/useApi';

/** Runs one save at a time and keeps the API's field errors and message for the form to show. */
export function useDriverForm() {
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const lock = useRef(false);
  const submit = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setFields({});
    setMessage('');
    try {
      await fn();
      return true;
    } catch (err) {
      const e = formErrors(err);
      setFields(e.fields);
      setMessage(Object.keys(e.fields).length ? '' : e.message);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, fields, message, submit, setFields, setMessage };
}
