import type { ReactNode } from 'react';
import { BrandMark } from '@/components/shell/BrandMark';

/** Sign-in and invite pages: a quiet brand panel on laptops and the form card beside it. */
export function AuthLayout({ tagline, children }: { tagline?: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen">
      <aside className="hidden w-[40%] max-w-[520px] flex-col justify-between bg-brand-dark p-10 text-white lg:flex">
        <p className="text-sm font-semibold text-white/80">Road freight, shipper to carrier</p>
        <p className="max-w-sm text-2xl font-semibold tracking-tight">Every load from booking to payment, in one place.</p>
        <p className="text-xs text-white/70">DigitRell transport management</p>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-[380px]">
          <div className="mb-5 flex items-center gap-2.5">
            <BrandMark size={32} />
            <div>
              <div className="text-base font-[650] leading-5">DigitRell TMS</div>
              {tagline && <div className="text-xs text-ink-muted">{tagline}</div>}
            </div>
          </div>
          <section className="rounded-card border border-line bg-surface p-5 shadow-card sm:p-6">{children}</section>
        </div>
      </div>
    </main>
  );
}
