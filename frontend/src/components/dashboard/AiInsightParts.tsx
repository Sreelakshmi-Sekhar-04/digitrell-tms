'use client';

import Link from 'next/link';
import type { AiInsight } from '@/types/dashboard.types';
import type { Tone } from '@/components/ui/Chip';

/** Pieces shared by the AI insights card, panel and page, on both the shipper and carrier sides. */

export const SEVERITY: Record<AiInsight['severity'], { label: string; tone: Tone; rank: number }> = {
  act: { label: 'Act now', tone: 'action', rank: 0 },
  watch: { label: 'Watch', tone: 'danger', rank: 1 },
  good: { label: 'Good news', tone: 'success', rank: 2 },
};

/** Where an insight or answer action goes on the shipper side. Carrier pages pass their own map. */
export const SHIPPER_TARGET_HREF: Record<string, string> = {
  'rate-cards': '/masters?tab=rate-cards',
  scorecard: '/reports',
  reports: '/reports',
  pods: '/shipments?tab=delivered',
  approvals: '/approvals',
  shipments: '/shipments',
};

export const linkCls =
  'inline-flex min-h-[32px] items-center whitespace-nowrap rounded-lg border border-line-strong bg-white px-2.5 text-[12px] font-semibold hover:bg-[#F1F5F4]';

export const updatedTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
    : null;

export function Sparkle({ size = 18, className = 'text-brand-dark' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" />
    </svg>
  );
}

/** Our own wording per target, so links read the same everywhere whatever the AI wrote. */
export const TARGET_LABEL: Record<string, string> = {
  'rate-cards': 'View rate cards',
  scorecard: 'View scorecard',
  reports: 'View reports',
  pods: 'View PODs',
  approvals: 'Review approvals',
  shipments: 'View shipments',
  quotes: 'View quotes',
  rates: 'View price list',
  fleet: 'View fleet',
  documents: 'View documents',
  invoices: 'View invoices',
};

const textLinkCls =
  'inline-flex min-h-[32px] items-center gap-1 whitespace-nowrap text-[13px] font-semibold text-brand-dark hover:underline';

/** A link to the target's page (outline button or plain text), or nothing when the target has no page. */
export function TargetLink({
  target,
  label,
  targetHref,
  variant = 'button',
  className = '',
  arrow = false,
}: {
  target: string;
  label: string;
  targetHref: Record<string, string>;
  variant?: 'button' | 'text';
  className?: string;
  arrow?: boolean;
}) {
  if (target === 'none' || !targetHref[target]) return null;
  const text = TARGET_LABEL[target] ?? label;
  return (
    <Link href={targetHref[target]} className={`${variant === 'text' ? textLinkCls : linkCls} ${className}`}>
      {text}
      {arrow && <span aria-hidden="true">&nbsp;→</span>}
    </Link>
  );
}

/** Insight list, most important first. */
export const sortInsights = (list: AiInsight[]) =>
  [...list].sort((a, b) => SEVERITY[a.severity].rank - SEVERITY[b.severity].rank);

const DOT: Record<AiInsight['severity'], string> = {
  act: 'bg-attention',
  watch: 'bg-tone-danger',
  good: 'bg-tone-success',
};

/** One insight as a single line: severity dot, the headline, and its action. */
export function InsightRow({ insight: i, targetHref }: { insight: AiInsight; targetHref: Record<string, string> }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg px-2 py-1.5 hover:bg-brand-soft">
      <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[i.severity]}`} title={SEVERITY[i.severity].label}>
        <span className="sr-only">{SEVERITY[i.severity].label}: </span>
      </span>
      <p className="min-w-0 flex-1 text-sm">{i.title}</p>
      <span className="shrink-0 pl-5 sm:pl-0">
        <TargetLink target={i.action.target} label={i.action.label} targetHref={targetHref} variant="text" />
      </span>
    </li>
  );
}

/** An AI message in the chat: sparkle avatar on the left, white bubble. */
export function AiBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-tint">
        <Sparkle size={14} />
      </span>
      <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-line bg-white px-4 py-3 shadow-sm">
        {children}
      </div>
    </div>
  );
}

/** Three bouncing dots while the AI is working. */
export function TypingDots({ label = 'Thinking' }: { label?: string }) {
  return (
    <div className="flex items-center gap-1.5 py-1" role="status" aria-label={label}>
      {[0, 150, 300].map((d) => (
        <span
          key={d}
          className="h-2 w-2 animate-bounce rounded-full bg-ink-muted/60"
          style={{ animationDelay: `${d}ms` }}
        />
      ))}
    </div>
  );
}

export function FiguresTable({ facts }: { facts: { label: string; value: string }[] }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {facts.map((f, n) => (
          <tr key={n} className="border-t border-line">
            <th scope="row" className="py-2 pr-3 text-left font-normal text-ink-muted">
              {f.label}
            </th>
            <td className="py-2 text-right font-semibold">{f.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
