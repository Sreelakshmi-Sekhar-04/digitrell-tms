/** A consignee in the shipper's Consignee master (GET /consignees). */
export interface Consignee {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  email: string | null;
  mobile: string | null;
  altPhone: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  address: string | null;
  deliveryNotes: string | null;
  isActive: boolean;
  loginEnabled: boolean;
  login: { email: string | null; state: 'ACTIVE' | 'INVITED' | 'REVOKED'; invitePath: string | null } | null;
}

export type ConsigneeForm = Record<
  'name' | 'contactName' | 'email' | 'mobile' | 'altPhone' | 'line1' | 'line2' | 'city' | 'state' | 'country' | 'postalCode' | 'deliveryNotes',
  string
>;

/** The consignee summary on a shipment. */
export interface ConsigneeRef {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  mobile: string | null;
  city: string | null;
  address: string | null;
}

/** The consignee's receipt of a shipment, as the shipper desk and the consignee see it. */
export interface ConsigneeReceipt {
  readyAt: string | null;
  readinessNote: string | null;
  receivedAt: string | null;
  receivedQty: number | null;
  shortageQty: number;
  damagedQty: number;
  remarks: string | null;
  decision: 'ACCEPTED' | 'REJECTED' | null;
  rejectReason: string | null;
  confirmedAt: string | null;
  confirmedBy: string | null;
  photos: { id: string; fileName: string; mimeType: string; at: string }[];
}

/** A driver's field report (driver app), as desk users see it. */
export interface DriverReport {
  id: string;
  kind: string;
  kindLabel: string;
  description: string;
  location: string | null;
  occurredAt: string | null;
  reportedAt: string;
  reportedBy: string | null;
  status: 'REPORTED' | 'ACKNOWLEDGED';
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  hasPhoto: boolean;
}
