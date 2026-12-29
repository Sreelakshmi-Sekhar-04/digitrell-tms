/** DigitRell staff roles (docs/admin). PLATFORM_ADMIN changes customer accounts; SUPPORT is read-only. */
export type PlatformRole = 'PLATFORM_ADMIN' | 'SUPPORT';

/** The signed-in staff member, as GET /platform/auth/me returns it. */
export interface PlatformStaff {
  id: string;
  email: string;
  name: string;
  role: PlatformRole;
}

export interface AdminNavItem {
  label: string;
  href: string;
  /** What the page will do (shown while it is a placeholder). */
  blurb: string;
  stage: number;
  /** Shown to platform admins only. */
  adminOnly?: boolean;
}

export type CompanyType = 'SHIPPER' | 'CARRIER';
/** What a customer company is called to staff: ONBOARDING until every setup step is done, then LIVE (computed, never stored). */
export type CompanyState = 'ONBOARDING' | 'LIVE' | 'SUSPENDED';
export type CompanyStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED';

export interface CompanyRow {
  id: string;
  name: string;
  type: CompanyType;
  status: CompanyStatus;
  state: CompanyState;
  /** A carrier a shipper added that has no login yet. */
  waitingApproval: boolean;
  checklist: { done: number; total: number };
  gstin: string | null;
  users: number;
  drivers: number;
  trucks: number;
  shipmentsThisMonth: number;
  lastActivity: string | null;
  createdAt: string;
}

export interface ChecklistItem {
  key: string;
  label: string;
  done: boolean;
}

export interface SeriesView {
  prefix: string;
  nextNumber: number;
  preview: string;
  issued: number;
  locked: boolean;
}

export interface CompanyUserRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  status: 'ACTIVE' | 'INVITED' | 'INACTIVE';
  inviteExpired: boolean;
}

export interface ApprovalContext {
  /** Shippers that added this carrier, with what each recorded (tax numbers: platform admins only). */
  addedBy: { shipperId: string; name: string; addedAt: string; gstin?: string | null; pan?: string | null }[];
  /** Platform admins only: the value the shippers agree on, to prefill the form. */
  gstin?: string | null;
  pan?: string | null;
  gstinDisputed?: boolean;
  panDisputed?: boolean;
}

export interface CompanyDetail {
  /** Set only while the carrier waits for approval. */
  approval: ApprovalContext | null;
  company: {
    waitingApproval: boolean;
    id: string;
    type: CompanyType;
    status: CompanyStatus;
    state: CompanyState;
    name: string;
    gstin: string | null;
    pan: string | null;
    address: string | null;
    phone: string | null;
    suspendedAt: string | null;
    suspendedReason: string | null;
    createdAt: string;
  };
  checklist: { items: ChecklistItem[]; done: number; total: number; state: CompanyState };
  users: CompanyUserRow[];
  counts: { drivers: number; trucks: number };
  series: { lr: SeriesView | null; invoice: SeriesView | null } | null;
  suspendImpact: { waitingShipments: number };
}

/** Returned when an admin is invited. The link is null in production (no way for staff to hold a way into an account). */
export interface InviteResult {
  inviteUrl: string | null;
  invitePath: string | null;
}

// ---------- people and support views (stage 3) ----------

export interface PersonRow {
  id: string;
  kind: 'USER' | 'DRIVER' | 'DRIVER_NO_LOGIN';
  name: string;
  email: string | null;
  /** Masked: +91******1234. */
  phone: string | null;
  role: string;
  status: 'ACTIVE' | 'INVITED' | 'INACTIVE' | 'NO_LOGIN';
  inviteExpired: boolean;
  company: { id: string; name: string; type: CompanyType; status: string } | null;
  canAct: boolean;
}

/** Result of a people action. The link is null unless the dev opt-in is on. */
export interface PersonActionResult extends InviteResult {
  person: { id: string; name: string; status: string };
  sentTo?: string;
  sessionsEnded?: number;
}

export interface SupportShipmentRow {
  id: string;
  number: string;
  status: string;
  origin: string | null;
  destination: string | null;
  material: string | null;
  pickupDate: string | null;
  counterparty: string | null;
  createdAt: string | null;
}

export interface SupportActivityRow {
  id: string;
  at: string;
  who: string;
  text: string;
  record: string | null;
  tripId: string | null;
}

// ---------- masters, audit, health, staff (stage 4) ----------

export interface TruckTypeRow {
  id: string;
  name: string;
  label: string;
  capacityMinKg: number | null;
  capacityMaxKg: number | null;
  capacityNote: string | null;
  sortOrder: number;
  isActive: boolean;
  inUse: number;
}
export interface BodyTypeRow {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
  inUse: number;
}
export interface MastersResult {
  source: 'database';
  truckTypes: TruckTypeRow[];
  bodyTypes: BodyTypeRow[];
}

export interface AuditEntry {
  id: string;
  at: string;
  staffId: string;
  staff: string;
  action: string;
  companyId: string | null;
  company: string | null;
  reason: string | null;
  data: Record<string, unknown>;
}
export interface AuditResult {
  page: number;
  pageSize: number;
  total: number;
  entries: AuditEntry[];
  filters: { staff: { id: string; name: string; role: string }[]; actions: string[] };
}

export interface HealthResult {
  api: { up: boolean };
  db: { up: boolean; latencyMs: number };
  migration?: { latest: string | null; appliedAt: string | null; failed: number };
  companiesByStatus?: Record<string, number>;
  activeSessions?: { customers: number; staff: number };
  tripsToday?: number;
  pendingNotifications?: number;
  failedLogins24h?: { staffLockouts: number; staffLockedNow: number; staffWithRecentFailures: number; note: string };
  checkedAt: string;
}

export interface StaffRow {
  id: string;
  email: string;
  name: string;
  role: PlatformRole;
  status: 'ACTIVE' | 'INVITED' | 'INACTIVE';
  inviteExpired: boolean;
  locked: boolean;
  lastLoginAt: string | null;
}
