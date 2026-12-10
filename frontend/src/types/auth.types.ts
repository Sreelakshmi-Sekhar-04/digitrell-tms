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
  /** What the user may do (backend permission map). */
  permissions?: string[];
}

/** What an invite link says about the person it is for. */
export interface InviteInfo {
  name: string;
  email: string | null;
  companyName: string;
  role: string;
}
