export interface BookingForm {
  pickupAddressId: string;
  dropAddressId: string;
  pickupDate: string;
  /** When the truck must be at the plant: YYYY-MM-DDTHH:mm (India time). */
  reportingAt: string;
  deliveryOrderNo: string;
  truckType: string;
  material: string;
  weightTonnes: string;
  receiverName: string;
  receiverPhone: string;
  notes: string;
}
export interface RecentBooking {
  pickupAddressId: string;
  dropAddressId: string;
  lane: string;
  pickupName: string;
  dropName: string;
  truckType: string;
  material: string;
  weightTonnes: number | null;
  lastBooked: string;
  deliveryOrderNo?: string | null;
}
/** A carrier on contract for this lane, in the order it will be offered the load. */
export interface OfferCarrier {
  id: string;
  name: string;
  /** Contract rate per trip from the carrier's rate card. */
  rate: number;
  transitDays: number | null;
  sequence: number;
  offeredFirst: boolean;
}
export interface BookingPreview {
  carriers: OfferCarrier[];
  offeredFirst: OfferCarrier;
  respondHours: number;
  respondBy: string;
}
export interface LaneInfo {
  ready: boolean;
  carriers: OfferCarrier[];
  route?: { origin: string; destination: string; truckType: string };
  noContractRate?: boolean;
  message?: string | null;
}
/** The trip a confirmed booking returns. */
export interface BookedTrip {
  id: string;
  number: string;
  quoteDeadline: string;
  carriersInLine: number;
  offeredTo: { name: string; rate: number };
}
