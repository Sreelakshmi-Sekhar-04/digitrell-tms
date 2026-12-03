import Link from 'next/link';
import { ERR_BOX } from '@/constants/carrier.constants';

/** Shown instead of the LR form until the carrier has set its LR series. */
export const NoSeries = () => (
  <p role="alert" className={ERR_BOX}>
    Set your LR series before issuing an LR.{' '}
    <Link href="/carrier/fleet?tab=profile#lr-series" className="underline">
      Open LR series
    </Link>
  </p>
);
