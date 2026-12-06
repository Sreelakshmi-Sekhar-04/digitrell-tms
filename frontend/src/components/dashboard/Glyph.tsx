import type { ReactNode } from 'react';

const PATHS = {
  truck: (
    <>
      <path d="M2 7h12v9H2zM14 10h4l3 3v3h-7z" />
      <circle cx="7" cy="18" r="1.8" />
      <circle cx="17" cy="18" r="1.8" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  coins: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
    </>
  ),
  document: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4M9 12h6M9 16h6" />
    </>
  ),
  inbox: (
    <>
      <path d="M3 13l3-8h12l3 8v6H3z" />
      <path d="M3 13h5l1 3h6l1-3h5" />
    </>
  ),
  receipt: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6" />
    </>
  ),
  percent: (
    <>
      <path d="M19 5L5 19" />
      <circle cx="7" cy="7" r="2.2" />
      <circle cx="17" cy="17" r="2.2" />
    </>
  ),
  bank: <path d="M3 10l9-6 9 6zM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />,
  gavel: <path d="M14 4l6 6-3 3-6-6zM9 9l-6 6 3 3 6-6M12 20h9" />,
  alert: (
    <>
      <path d="M12 4l9 16H3z" />
      <path d="M12 10v4M12 17.5v.01" />
    </>
  ),
  repeat: <path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  hourglass: <path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  chevron: <path d="M6 9l6 6 6-6" />,
  mail: (
    <>
      <path d="M3 6h18v12H3z" />
      <path d="M3 7l9 6 9-6" />
    </>
  ),
  signout: <path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />,
} satisfies Record<string, ReactNode>;

export type GlyphName = keyof typeof PATHS;
export type Tint = 'teal' | 'blue' | 'green' | 'purple' | 'orange' | 'red';

const TINT: Record<Tint, string> = {
  teal: 'bg-brand-tint text-brand',
  blue: 'bg-tone-progress-bg text-tone-progress',
  green: 'bg-tone-success-bg text-tone-success',
  purple: 'bg-tone-billing-bg text-tone-billing',
  orange: 'bg-tone-action-bg text-tone-action',
  red: 'bg-tone-danger-bg text-tone-danger',
};

/** Decorative stroke icon (the text next to it carries the meaning). */
export function Glyph({ name, size = 18, className = '' }: { name: GlyphName; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {PATHS[name]}
    </svg>
  );
}

/** Soft tinted rounded square holding a glyph. */
export function IconTile({
  name,
  tint,
  box = 36,
  size = 20,
}: {
  name: GlyphName;
  tint: Tint;
  box?: number;
  size?: number;
}) {
  return (
    <span
      aria-hidden="true"
      style={{ width: box, height: box }}
      className={`inline-flex shrink-0 items-center justify-center rounded-[10px] ${TINT[tint]}`}
    >
      <Glyph name={name} size={size} />
    </span>
  );
}
