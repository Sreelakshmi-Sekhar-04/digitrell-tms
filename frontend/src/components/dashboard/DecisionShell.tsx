import type { ReactNode } from 'react';
import { Glyph, IconTile, type GlyphName, type Tint } from '@/components/dashboard/Glyph';

const KIND_TEXT: Record<Tint, string> = {
  teal: 'text-brand-dark',
  blue: 'text-tone-progress',
  green: 'text-tone-success',
  purple: 'text-tone-billing',
  orange: 'text-tone-action',
  red: 'text-tone-danger',
};

/**
 * One decision as a row card: tinted icon, small uppercase kind, bold title, optional sub-line,
 * amount with "Waiting" under it, then actions (wrap below on phone). Shared by both Home screens.
 */
export function DecisionShell({
  icon,
  tint,
  kind,
  title,
  sub,
  amount,
  waiting,
  soft,
  actions,
  footer,
  testId,
}: {
  icon: GlyphName;
  tint: Tint;
  kind: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  amount?: string;
  waiting?: string;
  soft?: boolean;
  actions?: ReactNode;
  footer?: ReactNode;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      className={`rounded-xl border px-3.5 py-2.5 ${soft ? 'border-[#F3DDBD] bg-[#FFF9F0]' : 'border-line bg-white'}`}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-[220px] flex-1 items-center gap-3">
          <IconTile name={icon} tint={tint} box={32} size={16} />
          <div className="min-w-0">
            <div className={`text-[10.5px] font-bold uppercase tracking-wide ${KIND_TEXT[tint]}`}>{kind}</div>
            <div className="text-sm font-semibold leading-snug">{title}</div>
            {sub && <div className="text-xs text-ink-muted">{sub}</div>}
          </div>
        </div>
        {(amount || waiting) && (
          <div className="text-left sm:text-right">
            {amount && <div className="tabular font-display text-[15px] font-bold">{amount}</div>}
            {waiting && (
              <div className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted sm:justify-end">
                <Glyph name="hourglass" size={12} />
                {waiting}
              </div>
            )}
          </div>
        )}
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {footer && <div className="mt-3">{footer}</div>}
    </div>
  );
}

export const outlineBtn =
  'inline-flex min-h-[32px] items-center justify-center rounded-lg border border-line-strong bg-white px-3 text-[12.5px] font-semibold text-ink hover:bg-[#F1F5F4]';
