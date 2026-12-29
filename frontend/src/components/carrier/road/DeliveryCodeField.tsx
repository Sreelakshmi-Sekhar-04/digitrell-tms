import { TextField } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { timeIST } from '@/utils/date.utils';
import { CONFIRMED_BY_LABEL } from '@/constants/delivery.constants';
import type { DeliveryCodeStatus } from '@/types/carrier.types';

/**
 * The receiver's delivery code: sent by SMS to the consignee (or the consignor, on a return) at Reached drop.
 * The driver asks for it after unloading and types it in to mark the shipment delivered. Not needed once the
 * consignee confirmed through their link or the shipper confirmed receipt. The code is never shown to the carrier.
 */
export function DeliveryCodeField({
  code,
  value,
  onChange,
  error,
  busy,
  onResend,
}: {
  code: DeliveryCodeStatus | null;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  busy: boolean;
  onResend: () => void;
}) {
  if (code?.confirmedAt)
    return (
      <p className="mb-3 rounded-card bg-tone-success-bg px-4 py-2.5 text-sm">
        {CONFIRMED_BY_LABEL[code.confirmedBy ?? ''] ?? 'Delivery confirmed.'}. No code needed.
      </p>
    );
  const who = code?.recipient === 'CONSIGNOR' ? 'consignor' : 'consignee';
  const expired = !!code?.expiresAt && new Date(code.expiresAt).getTime() < Date.now();
  const sent = !code?.sentAt
    ? 'No code has been sent yet.'
    : code.locked
      ? 'Too many wrong codes. Send a new one.'
      : expired
        ? 'The code has expired. Send a new one.'
        : `Sent to the ${who}${code.to ? ` (${code.to})` : ''} at ${timeIST(code.sentAt)}, valid till ${timeIST(code.expiresAt!)}.`;
  return (
    <div className="mb-3 flex flex-wrap items-start gap-3">
      <div className="w-64">
        <TextField
          label="Delivery code"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          value={value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          error={error}
          placeholder="6 digits"
          help={`${sent} Ask the ${who} for it after unloading and counting.`}
        />
      </div>
      <Button variant="secondary" className="mt-[26px]" loading={busy} onClick={onResend}>
        Send the code again
      </Button>
    </div>
  );
}
