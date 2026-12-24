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
  /** Set for a driver's login (role DRIVER). */
  driverId?: string | null;
}

/** What an invite link says about the person it is for. */
export interface InviteInfo {
  name: string;
  email: string | null;
  /** A driver's invite carries the mobile number and no email. */
  phone?: string | null;
  companyName: string;
  role: string;
}
