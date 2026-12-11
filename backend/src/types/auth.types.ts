export interface AuthUser {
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
  /** Which app this user works in: their company's workspace, or the driver / consignee portal. */
  portal: 'SHIPPER' | 'CARRIER' | 'DRIVER' | 'CONSIGNEE';
  /** Every permission the user's roles give (constants/permission.constants.ts). */
  permissions: string[];
  /** Set for a driver-portal user: the Driver record they are. */
  driverId: string | null;
  /** Set for a consignee-portal user: the Consignee record they receive for. */
  consigneeId: string | null;
}

/** Who did something: stored in audit rows and notifications. */
export interface Actor {
  id: string;
  name: string;
  roles: string[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionToken?: string;
    }
  }
}

export {};
