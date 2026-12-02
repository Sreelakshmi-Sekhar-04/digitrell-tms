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
