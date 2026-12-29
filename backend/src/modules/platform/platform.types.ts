import type { PlatformRole } from './platform.constants';

/** The signed-in DigitRell staff member as the admin app sees it (never the password hash or invite token). */
export interface PlatformStaff {
  id: string;
  email: string;
  name: string;
  role: PlatformRole;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requirePlatform only. Tenant routes never read it. */
      platformUser?: PlatformStaff;
      platformTokenHash?: string;
    }
  }
}

export {};
