export interface SessionUser {
  id: string;
  name: string;
  email: string | null;
  role: string;
  /** Every role held, main role first (carrier users may hold several). */
  roles: string[];
  companyId: string;
  companyName: string;
  companyType: 'SHIPPER' | 'CARRIER';
  approvalLimit: number | null;
  /** Which app the user works in. Drivers and consignees get their own portal, never the workspace. */
  portal: Portal;
  /** What the user's roles allow (the API checks every request; the app only uses this to choose screens). */
  permissions: string[];
  driverId: string | null;
  consigneeId: string | null;
}

export type Portal = 'SHIPPER' | 'CARRIER' | 'DRIVER' | 'CONSIGNEE';

/** What an invite link says about the person it is for. */
export interface InviteInfo {
  name: string;
  email: string | null;
  companyName: string;
  role: string;
}
