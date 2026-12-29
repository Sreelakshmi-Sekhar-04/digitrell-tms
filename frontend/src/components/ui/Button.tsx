import Link from 'next/link';
import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ComponentProps } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'md' | 'sm';

const base =
  'relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-btn border font-medium leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-55';
const variants: Record<ButtonVariant, string> = {
  primary: 'border-brand bg-brand text-white hover:border-brand-dark hover:bg-brand-dark',
  secondary: 'border-line-strong bg-surface text-ink shadow-card hover:bg-hover',
  danger: 'border-tone-danger-line bg-surface text-tone-danger hover:bg-tone-danger-bg',
  ghost: 'border-transparent bg-transparent text-brand-dark hover:bg-brand-tint',
};
const sizes: Record<ButtonSize, [string, string]> = {
  md: ['px-3.5 text-sm', 'min-h-[36px] touch:min-h-[44px]'],
  sm: ['px-2.5 text-xs', 'min-h-[30px] touch:min-h-[44px]'],
};

/** Classes of a design-system button, for the rare element that is not a Button or LinkButton. */
export function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', className = '') {
  const [pad, height] = sizes[size];
  // A caller that sets its own min-height keeps it on touch too.
  const own = /(^|\s)min-h-/.test(className);
  return `${base} ${variants[variant]} ${pad} ${own ? '' : height} ${className}`;
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

/** 36px (sm 30px) with a mouse, 44px on touch and phones; one primary per page. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading = false, className = '', children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, className)}
      {...rest}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
        />
      )}
      {children}
    </button>
  );
});

export type LinkButtonProps = ComponentProps<typeof Link> &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { variant?: ButtonVariant; size?: ButtonSize };

/** A link that looks like a Button: same variants and sizes. */
export function LinkButton({ variant = 'primary', size = 'md', className = '', ...rest }: LinkButtonProps) {
  return <Link className={buttonClasses(variant, size, className)} {...rest} />;
}
