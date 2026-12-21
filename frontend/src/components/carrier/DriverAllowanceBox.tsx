'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formErrors } from '@/hooks/useApi';
import { useToast } from '@/components/ui/Toast';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';

/** The pay per delivered trip for one driver (Drivers drawer). It is copied onto each trip's account at delivery; changing it does not touch past trips. */
export function DriverAllowanceBox({ driverId, current, canManage, onChanged }: { driverId: string; current: number | null | undefined; canManage: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState(current != null ? String(current) : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(current != null ? String(current) : ''), [current, driverId]);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await api(`/carrier/fleet/drivers/${driverId}/allowance`, { method: 'PATCH', json: { tripAllowance: value.trim() === '' ? null : value } });
      toast({ tone: 'success', title: 'Trip pay saved.', text: 'It applies to trips delivered from now on.' });
      onChanged();
    } catch (e) {
      const f = formErrors(e);
      setError(f.fields.tripAllowance ?? f.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-card border border-line p-3" data-testid="allowance-box">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[160px] flex-1">
          <TextField label="Pay per trip (₹)" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} error={error} disabled={!canManage} placeholder="e.g. 2000" help="Paid to the driver for each delivered trip." />
        </div>
        {canManage && (
          <Button variant="secondary" loading={busy} onClick={save} data-testid="allowance-save">
            Save pay
          </Button>
        )}
      </div>
    </div>
  );
}
