import { prettyPhone } from '@/utils/format.utils';

/** A phone number that dials when tapped. */
export function PhoneLink({ phone, className = '' }: { phone: string | null; className?: string }) {
  if (!phone) return <span>{prettyPhone(phone)}</span>;
  return (
    <a
      href={`tel:${phone.replace(/[^\d+]/g, '')}`}
      className={`inline-flex items-center whitespace-nowrap font-medium text-brand-dark underline-offset-2 hover:underline touch:min-h-[44px] ${className}`}
    >
      {prettyPhone(phone)}
    </a>
  );
}
