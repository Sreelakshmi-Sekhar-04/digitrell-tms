import type { ButtonHTMLAttributes, ReactNode } from 'react';

/** The large controls of the driver's page: 56 px and up, 18 px text, strong contrast for sunlight. */

const PATHS = {
  truck:
    'M3 6h11v10H3zM14 10h4l3 3v3h-7zM7 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17.5 18.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  pin: 'M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  paper: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  alert: 'M12 4 2.5 20h19zM12 10v4M12 17v.01',
  camera: 'M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  check: 'm5 13 4 4L19 7',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  tool: 'M14.5 6.5a4 4 0 0 0-5 5L4 17l3 3 5.5-5.5a4 4 0 0 0 5-5L15 12l-3-3z',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

const CONTROL =
  'flex w-full min-w-0 items-center justify-center gap-2.5 rounded-card border-2 px-4 py-2 text-center font-bold leading-snug [overflow-wrap:anywhere]';
const PRIMARY = 'min-h-[64px] border-brand-dark bg-brand-dark text-xl text-white active:bg-brand';
const SECONDARY = 'min-h-[56px] border-brand-dark bg-white text-lg text-brand-dark active:bg-brand-tint';
export const controlClass = (primary: boolean) => `${CONTROL} ${primary ? PRIMARY : SECONDARY}`;

interface BigButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  primary?: boolean;
  icon?: IconName;
  /** What to say while the update is on its way; also shows a spinner. */
  busyText?: string | false;
}

export function BigButton({ primary = false, icon, busyText, children, className = '', ...rest }: BigButtonProps) {
  return (
    <button
      type="button"
      aria-busy={!!busyText || undefined}
      className={`${controlClass(primary)} disabled:opacity-70 ${className}`}
      {...rest}
    >
      {busyText ? (
        <span
          aria-hidden="true"
          className="h-5 w-5 shrink-0 animate-spin rounded-full border-[3px] border-current border-r-transparent"
        />
      ) : (
        icon && <Icon name={icon} />
      )}
      <span className="min-w-0">{busyText || children}</span>
    </button>
  );
}

/** The question of the current card. Focus moves here after a tap, so it shows a ring. */
export const NOW_HEADING =
  'rounded-md font-sans font-bold leading-snug tracking-normal focus:outline focus:outline-2 focus:outline-offset-4 focus:outline-brand';

export const INPUT_CLASS =
  'min-h-[56px] w-full rounded-btn border-2 border-ink-muted bg-white px-3.5 py-2 text-lg text-ink aria-[invalid=true]:border-tone-danger';

/** A question with its input under it; the error is tied to the input by `${id}-err`. */
export function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | false;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-base font-bold text-ink">
        {label}
      </label>
      {children}
      {error && <FieldError id={`${id}-err`}>{error}</FieldError>}
    </div>
  );
}

export const FieldError = ({ id, children }: { id?: string; children: ReactNode }) => (
  <p id={id} role="alert" className="mt-1.5 text-base font-bold text-tone-danger">
    {children}
  </p>
);

/** Why the last tap did not go through, just above the button to tap again. */
export const Problem = ({ children }: { children: ReactNode }) => (
  <p
    role="alert"
    className="flex items-center gap-2.5 rounded-btn bg-tone-danger-bg px-3.5 py-3 text-lg font-bold leading-snug text-tone-danger"
  >
    <Icon name="alert" />
    <span className="min-w-0">{children}</span>
  </p>
);

/** One large choice. The real radio covers the tile, so the whole tile can be tapped. */
export function ChoiceTile({
  name,
  checked,
  onPick,
  children,
}: {
  name: string;
  checked: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <label className="relative block min-w-0">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onPick}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
      />
      <span className="flex min-h-[60px] flex-col items-center justify-center rounded-btn border-2 border-ink-muted bg-white px-1 py-1.5 text-center text-base font-bold leading-snug text-ink [overflow-wrap:anywhere] peer-checked:border-brand-dark peer-checked:bg-brand-dark peer-checked:text-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand">
        {children}
      </span>
    </label>
  );
}
