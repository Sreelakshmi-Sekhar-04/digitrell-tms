/** A truck type from the master data (GET /vehicle-types). `name` is the stored value; `label` is shown. */
export interface TruckTypeOption {
  id: string;
  name: string;
  label: string;
  capacityMinKg: number | null;
  capacityMaxKg: number | null;
  capacityNote: string | null;
  /** "7 T", "15–18 T", "Based on configuration", or null when none is recorded. */
  capacity: string | null;
}

/** A truck body type from the master data. */
export interface BodyTypeOption {
  id: string;
  name: string;
}

export interface VehicleTypes {
  truckTypes: TruckTypeOption[];
  bodyTypes: BodyTypeOption[];
}
