import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

/** A load error with a retry button (portals are often used on weak mobile networks). */
export function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card className="p-5" role="alert">
      <p className="text-sm font-semibold text-tone-danger">{message}</p>
      <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </Card>
  );
}

/** One labelled value in a details list. */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</dt>
      <dd className="text-[15px] text-ink">{children ?? '—'}</dd>
    </div>
  );
}

/** A card section with a heading. */
export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** A tap-to-call link for a phone number (shown only where the API sent one). */
export function CallLink({ phone, label }: { phone: string | null | undefined; label?: string }) {
  if (!phone) return <>—</>;
  return (
    <a href={`tel:${phone}`} className="font-semibold text-brand-dark underline-offset-2 hover:underline">
      {label ?? phone}
    </a>
  );
}
