export interface DriverTripRow {
  id: string;
  number: string;
  status: string;
  statusLabel: string;
  from: { name: string; city: string } | null;
  to: { name: string; city: string } | null;
  pickupDate: string | null;
  reportingAt: string | null;
  eta: string | null;
  deliveredAt: string | null;
  truckNumber: string | null;
  nextStep: string;
  canOpen: boolean;
  handedOver?: boolean;
  assignedAt?: string;
  endedAt?: string | null;
  endReason?: string | null;
}

export interface DriverHome {
  name: string;
  active: DriverTripRow | null;
  upcoming: DriverTripRow[];
  pending: { tripId: string; number: string; step: string }[];
  counts: { assigned: number; upcoming: number };
}

export interface DriverPlace {
  name: string;
  line1: string | null;
  city: string;
  contactName: string | null;
  contactPhone: string | null;
  hours: string | null;
}

export interface DriverIssue {
  id: string;
  reason: string | null;
  label: string;
  description: string;
  status: string;
  location: string | null;
  at: string;
  photos: { id: string; fileName: string }[];
}

export interface DriverTrip {
  id: string;
  number: string;
  status: string;
  statusLabel: string;
  nextStep: string;
  steps: Record<string, string>;
  pickup: DriverPlace | null;
  drop: DriverPlace | null;
  pickupDate: string | null;
  reportingAt: string | null;
  pickupEta: string | null;
  eta: string | null;
  lastLocation: string | null;
  lastUpdateAt: string | null;
  deliveredAt: string | null;
  consignee: { name: string; contactName: string | null; phone: string | null; deliveryNotes: string | null } | null;
  vehicle: { number: string | null; truckType: string | null; bodyType: string | null };
  cargo: {
    summary: string | null;
    weightKg: number | null;
    oversized: boolean;
    lines: { name: string; qty: number | null; unit: string | null }[];
  };
  instructions: string | null;
  deliveryOrderNo: string | null;
  lrNumber: string | null;
  pod: {
    uploaded: boolean;
    accepted: boolean;
    status: 'SUBMITTED' | 'PENDING_VERIFICATION' | 'APPROVED' | 'REJECTED' | null;
    rejectReason: string | null;
    pages: { id: string; fileName: string; mimeType: string }[];
    canUpload: boolean;
    history: { id: string; status: string; uploadedAt: string; rejectReason: string | null }[];
  };
  expenses: DriverExpenseRow[];
  expenseApprovedTotal: number;
  openIssue: { kind: string; description: string; status: string } | null;
  issues: DriverIssue[];
  timeline: {
    action: string;
    label: string;
    at: string;
    location: string | null;
    remarks?: string | null;
    photo?: { id: string; fileName: string } | null;
    detail: string | null;
  }[];
}

export interface DriverProfile {
  name: string;
  phone: string;
  email: string | null;
  language: string;
  licenceNumber: string | null;
  licenceClass: string | null;
  licenceExpiry: string | null;
  carrier: { name: string; phone: string | null } | null;
}

export interface DriverExpenseRow {
  id: string;
  type: string;
  amount: number | null;
  currency: string;
  expenseDate: string | null;
  remarks: string | null;
  source: 'DRIVER' | 'CARRIER';
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  hasReceipt: boolean;
  rejectReason: string | null;
  createdAt: string;
}
