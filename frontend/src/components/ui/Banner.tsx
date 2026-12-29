import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon';

export type BannerTone = 'info' | 'action' | 'success' | 'danger';

const tones: Record<BannerTone, { box: string; icon: IconName }> = {
  info: { box: 'border-tone-progress-line bg-tone-progress-bg text-tone-progress-ink', icon: 'info' },
  action: { box: 'border-tone-action-line bg-tone-action-bg text-tone-action-ink', icon: 'clock' },
  success: { box: 'border-tone-success-line bg-tone-success-bg text-tone-success-ink', icon: 'check-circle' },
  danger: { box: 'border-tone-danger-line bg-tone-danger-bg text-tone-danger-ink', icon: 'alert' },
};

/** A message inside the page, with an optional button. role="alert" for danger, otherwise "status". */
export function Banner({
  tone = 'info',
  title,
  children,
  action,
  id,
  className = '',
}: {
  tone?: BannerTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  id?: string;
  className?: string;
}) {
  const t = tones[tone];
  return (
    <div
      id={id}
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border px-3 py-2.5 text-sm ${t.box} ${className}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Icon name={t.icon} size={18} className="mt-px" />
        <div className="min-w-0">
          {title && <p className="font-semibold">{title}</p>}
          {children && <div>{children}</div>}
        </div>
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </div>
  );
}
