import { Banner } from '@/components/ui/Banner';
import Link from 'next/link';

/** Shown instead of the LR form until the carrier has set its LR series. */
export const NoSeries = () => (
  <Banner tone="danger" className="mb-3">
Set your LR series before issuing an LR.{' '}
    <Link href="/carrier/fleet?tab=profile#lr-series" className="underline">
      Open LR series
    </Link>
</Banner>
);
