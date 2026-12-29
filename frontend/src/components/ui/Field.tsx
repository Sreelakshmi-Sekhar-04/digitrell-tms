import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Icon } from './Icon';

/** The look shared by inputs, selects and textareas. Add a height class where it is used. */
export const inputClass = (error?: string) =>
  `w-full rounded-btn border bg-surface px-2.5 text-base text-ink placeholder:text-ink-muted/70 focus:border-brand focus:outline focus:outline-2 focus:outline-offset-0 focus:outline-brand disabled:bg-hover disabled:text-ink-muted touch:text-[16px] ${error ? 'border-tone-danger bg-tone-danger-bg/20' : 'border-line-strong'}`;
export const CONTROL_HEIGHT = 'min-h-[36px] touch:min-h-[44px]';
const heightFor = (className: string) => (/(^|\s)min-h-/.test(className) ? '' : CONTROL_HEIGHT);

export interface FieldShellProps {
  label: string;
  required?: boolean;
  optional?: boolean;
  help?: ReactNode;
  error?: string;
  id: string;
  children: ReactNode;
}

/** Label above, control, then error or help. Ids: `${id}-label`, `${id}-err`, `${id}-help`. */
export function FieldShell({ label, required, optional, help, error, id, children }: FieldShellProps) {
  return (
    <div className="min-w-0">
      <label id={`${id}-label`} htmlFor={id} className="mb-1 block text-sm font-medium text-ink-soft">
        {label}
        {/* Required is announced by the input's `required`; the asterisk is visual only. */}
        {required && (
          <span aria-hidden="true" className="text-attention">
            {' '}
            *
          </span>
        )}
        {optional && <span className="font-normal text-ink-muted"> (optional)</span>}
      </label>
      {children}
      {error ? (
        <p id={`${id}-err`} role="alert" className="mt-1 text-xs font-medium text-tone-danger">
          {error}
        </p>
      ) : help ? (
        <p id={`${id}-help`} className="mt-1 text-xs text-ink-muted">
          {help}
        </p>
      ) : null}
    </div>
  );
}

const describedBy = (id: string, error?: string, help?: ReactNode) => (error ? `${id}-err` : help ? `${id}-help` : undefined);

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  help?: ReactNode;
  error?: string;
  optional?: boolean;
  trailing?: ReactNode;
}

/** Label on top, help or error below. Errors keep what the user typed. */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, help, error, optional, required, id, className = '', trailing, ...rest },
  ref,
) {
  const autoId = useId();
  const fid = id ?? autoId;
  return (
    <FieldShell label={label} required={required} optional={optional} help={help} error={error} id={fid}>
      <div className="relative">
        <input
          ref={ref}
          id={fid}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fid, error, help)}
          className={`${inputClass(error)} ${heightFor(className)} ${trailing ? 'pr-20' : ''} ${className}`}
          {...rest}
        />
        {trailing && <div className="absolute inset-y-0 right-1 flex items-center">{trailing}</div>}
      </div>
    </FieldShell>
  );
});

export interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  help?: ReactNode;
  error?: string;
  optional?: boolean;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, help, error, optional, required, id, className = '', children, ...rest },
  ref,
) {
  const autoId = useId();
  const fid = id ?? autoId;
  return (
    <FieldShell label={label} required={required} optional={optional} help={help} error={error} id={fid}>
      <div className="relative">
        <select
          ref={ref}
          id={fid}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fid, error, help)}
          className={`${inputClass(error)} ${heightFor(className)} appearance-none truncate pr-8 ${className}`}
          {...rest}
        >
          {children}
        </select>
        <Icon name="chevron" size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted" />
      </div>
    </FieldShell>
  );
});

export interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  help?: ReactNode;
  error?: string;
  optional?: boolean;
}

export const TextAreaField = forwardRef<HTMLTextAreaElement, TextAreaFieldProps>(function TextAreaField(
  { label, help, error, optional, required, id, className = '', rows = 3, ...rest },
  ref,
) {
  const autoId = useId();
  const fid = id ?? autoId;
  return (
    <FieldShell label={label} required={required} optional={optional} help={help} error={error} id={fid}>
      <textarea
        ref={ref}
        id={fid}
        rows={rows}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fid, error, help)}
        className={`${inputClass(error)} block py-2 ${className}`}
        {...rest}
      />
    </FieldShell>
  );
});
