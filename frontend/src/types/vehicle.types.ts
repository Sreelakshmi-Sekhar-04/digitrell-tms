/** A truck type from the master data (GET /vehicle-types). `name` is the stored value; `label` is shown. */
export interface TruckTypeOption {
  id: string;
  name: string;
  label: string;
  capacityMinKg: number | null;
  capacityMaxKg: number | null;
  capacityNote: string | null;
  /** "7 T" or "15–18 T"; null when no figure is recorded (e.g. ISO containers). */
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
