'use client';

import { useAuth } from '@/lib/auth';
import { hasRole } from '@/utils/carrier.utils';

/** True when the signed-in carrier user may record trip steps (owner or traffic manager). */
export function useCanRun() {
  const { user } = useAuth();
  return hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');
}
