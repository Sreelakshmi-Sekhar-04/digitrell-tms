import { LinkButton } from '@/components/ui/Button';
import { BrandMark } from '@/components/shell/BrandMark';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <BrandMark size={36} />
      <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-ink-muted">404</p>
      <h1 className="mt-1 text-xl font-[650]">Page not found</h1>
      <p className="mt-1 max-w-sm text-sm text-ink-muted">The link may be old or mistyped. Your trips and bookings are safe.</p>
      <LinkButton href="/" className="mt-4">
        Go to Home
      </LinkButton>
    </main>
  );
}
